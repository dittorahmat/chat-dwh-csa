import { eq } from 'drizzle-orm';
import { neon } from '@neondatabase/serverless';
import type { AppDb } from '../db/app-db';
import { dwhConnectionSettings } from '../db/schema';
import { createPgDwhClient } from '../db';
import type { DwhClient } from '../app';
import type { IntrospectedTable } from '../semantic/mdl-merge';
import { decryptSecret, encryptSecret, maskConnectionUrl } from './crypto';
import { detectSupportedDialect, getDialectAdapter, type SupportedDwhDialect } from './dialect-adapters';

const DEFAULT_CONNECTION_ID = 'active';

export interface DwhConnectionInfo {
  configured: boolean;
  dialect?: string;
  host?: string | null;
  port?: number | null;
  databaseName?: string | null;
  username?: string | null;
  maskedUrl: string | null;
  updatedAt?: Date;
}

export interface IntrospectedForeignKey {
  fromModel: string;
  fromColumn: string;
  toModel: string;
  toColumn: string;
}

export interface IntrospectionResult {
  tables: IntrospectedTable[];
  foreignKeys: IntrospectedForeignKey[];
  dialect: SupportedDwhDialect;
}

function createDynamicDwhClient(url: string): DwhClient {
  if (url.includes('neon.tech')) {
    const sql = neon(url);
    return {
      async ping() {
        const rows = await sql`SELECT 1 AS ok`;
        return Array.isArray(rows) && rows.length > 0;
      },
      async executeQuery(queryText: string) {
        const rows = (await sql.query(queryText)) as Record<string, unknown>[];
        const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
        return { rows, columns };
      },
    };
  }
  return createPgDwhClient(url);
}

function parseConnectionMetadata(rawUrl: string): {
  host: string | null;
  port: number | null;
  databaseName: string | null;
  username: string | null;
} {
  try {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.hostname || null,
      port: parsed.port ? Number(parsed.port) : null,
      databaseName: parsed.pathname.replace(/^\//, '') || null,
      username: parsed.username || null,
    };
  } catch {
    return { host: null, port: null, databaseName: null, username: null };
  }
}

export async function getDwhConnectionInfo(appDb: AppDb | undefined): Promise<DwhConnectionInfo> {
  if (!appDb) {
    return { configured: false, maskedUrl: null };
  }
  const rows = await appDb.db
    .select()
    .from(dwhConnectionSettings)
    .where(eq(dwhConnectionSettings.id, DEFAULT_CONNECTION_ID));
  const row = rows[0];
  if (!row) {
    return { configured: false, maskedUrl: null };
  }
  return {
    configured: true,
    dialect: row.dialect,
    host: row.host,
    port: row.port,
    databaseName: row.databaseName,
    username: row.username,
    maskedUrl: row.maskedUrl,
    updatedAt: row.updatedAt,
  };
}

export async function saveDwhConnection(
  appDb: AppDb,
  params: {
    url: string;
    dialect?: string;
    encryptionKey: string;
    updatedBy?: string | null;
  }
): Promise<DwhConnectionInfo> {
  const rawUrl = params.url.trim();
  const dialect = detectSupportedDialect(rawUrl, params.dialect?.trim());
  const encryptedUrl = encryptSecret(rawUrl, params.encryptionKey);
  const maskedUrl = maskConnectionUrl(rawUrl);
  const meta = parseConnectionMetadata(rawUrl);
  const now = new Date();

  await appDb.db
    .insert(dwhConnectionSettings)
    .values({
      id: DEFAULT_CONNECTION_ID,
      dialect,
      ...meta,
      encryptedUrl,
      maskedUrl,
      updatedBy: params.updatedBy ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: dwhConnectionSettings.id,
      set: {
        dialect,
        ...meta,
        encryptedUrl,
        maskedUrl,
        updatedBy: params.updatedBy ?? null,
        updatedAt: now,
      },
    });

  return {
    configured: true,
    dialect,
    ...meta,
    maskedUrl,
    updatedAt: now,
  };
}

export async function resolveActiveDwhClient(
  appDb: AppDb | undefined,
  fallbackClient: DwhClient,
  encryptionKey: string
): Promise<{ client: DwhClient; dialect: SupportedDwhDialect }> {
  if (!appDb) {
    return { client: fallbackClient, dialect: 'postgres' };
  }
  const rows = await appDb.db
    .select()
    .from(dwhConnectionSettings)
    .where(eq(dwhConnectionSettings.id, DEFAULT_CONNECTION_ID));
  const row = rows[0];
  const dialect = (row?.dialect as SupportedDwhDialect | undefined) ?? 'postgres';
  if (!row?.encryptedUrl) {
    return { client: fallbackClient, dialect };
  }
  const url = decryptSecret(row.encryptedUrl, encryptionKey);
  return { client: createDynamicDwhClient(url), dialect };
}

export async function testDwhConnection(
  appDb: AppDb | undefined,
  fallbackClient: DwhClient,
  encryptionKey: string
): Promise<boolean> {
  const { client } = await resolveActiveDwhClient(appDb, fallbackClient, encryptionKey);
  return client.ping();
}

export async function introspectDwhSchema(
  appDb: AppDb | undefined,
  fallbackClient: DwhClient,
  encryptionKey: string
): Promise<IntrospectionResult> {
  const { client, dialect } = await resolveActiveDwhClient(appDb, fallbackClient, encryptionKey);
  const adapter = getDialectAdapter(dialect);

  const result = await client.executeQuery(adapter.columnsQuery);
  const byTable = new Map<string, IntrospectedTable>();
  for (const row of result.rows) {
    const tableName = String(row.table_name ?? '');
    const colName = String(row.column_name ?? '');
    const dataType = String(row.data_type ?? 'text');
    if (!tableName || !colName) continue;
    const entry = byTable.get(tableName) ?? { name: tableName, columns: [] };
    entry.columns.push({ name: colName, type: dataType });
    byTable.set(tableName, entry);
  }

  const foreignKeys: IntrospectedForeignKey[] = [];
  if (adapter.foreignKeysQuery) {
    try {
      const fkResult = await client.executeQuery(adapter.foreignKeysQuery);
      for (const row of fkResult.rows) {
        const fromModel = String(row.from_table ?? '');
        const fromColumn = String(row.from_column ?? '');
        const toModel = String(row.to_table ?? '');
        const toColumn = String(row.to_column ?? '');
        if (!fromModel || !fromColumn || !toModel || !toColumn) continue;
        foreignKeys.push({ fromModel, fromColumn, toModel, toColumn });
      }
    } catch {
      // Ignore FK introspection errors if DB user lacks constraint metadata privileges
    }
  }

  return {
    tables: Array.from(byTable.values()),
    foreignKeys,
    dialect,
  };
}
