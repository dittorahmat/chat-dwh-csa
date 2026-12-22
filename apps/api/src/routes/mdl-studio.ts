import type { Hono, MiddlewareHandler } from 'hono';
import { eq, and } from 'drizzle-orm';
import type { AppDb } from '../db/app-db';
import {
  dwhConnectionSettings,
  mdlColumns,
  mdlMetrics,
  mdlModels,
  mdlRelationships,
} from '../db/schema';
import { decryptSecret, encryptSecret, maskConnectionUrl } from '../settings/crypto';
import { createPgDwhClient } from '../db';
import { neon } from '@neondatabase/serverless';
import {
  deleteMdlMetric,
  deleteMdlRelationship,
  invalidateMdlRegistryCache,
  listMdlModelsWithStatus,
  saveModelsWithStatusToAppDb,
} from '../semantic/mdl-store';
import { mergeIntrospectedSchema, type IntrospectedTable } from '../semantic/mdl-merge';
import type { MdlCardinality } from '../semantic/mdl';
import type { DwhClient } from '../app';
import type { LLMProvider } from '../llm/provider';
import { stripMarkdownFences } from '../llm/provider';

const VALID_CARDINALITIES = new Set<string>([
  'ONE_TO_ONE',
  'ONE_TO_MANY',
  'MANY_TO_ONE',
  'MANY_TO_MANY',
]);

export interface MdlStudioRouteDeps {
  requireAuth: MiddlewareHandler;
  getAppDb: () => AppDb | undefined;
  dwhClient: DwhClient;
  resolveLlm?: () => LLMProvider;
  getEncryptionKey: () => string;
}

const DEFAULT_CONNECTION_ID = 'active';

export function registerMdlStudioRoutes(
  app: Hono<{ Variables: { user: { id: string; role?: string } | undefined; session: unknown } }>,
  deps: MdlStudioRouteDeps
): void {
  const requireAdmin: MiddlewareHandler = async (c, next) => {
    const user = c.get('user') as { id: string; role?: string } | undefined;
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    if (user.role !== undefined && user.role !== 'admin') {
      return c.json({ error: 'Forbidden: Admin access required' }, 403);
    }
    await next();
  };

  app.get('/api/settings/dwh-connection', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) {
      return c.json({ configured: false, maskedUrl: null });
    }
    const rows = await appDb.db
      .select()
      .from(dwhConnectionSettings)
      .where(eq(dwhConnectionSettings.id, DEFAULT_CONNECTION_ID));
    const row = rows[0];
    if (!row) {
      return c.json({ configured: false, maskedUrl: null });
    }
    return c.json({
      configured: true,
      dialect: row.dialect,
      host: row.host,
      port: row.port,
      databaseName: row.databaseName,
      username: row.username,
      maskedUrl: row.maskedUrl,
      updatedAt: row.updatedAt,
    });
  });

  app.put('/api/settings/dwh-connection', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) {
      return c.json({ error: 'App DB not configured' }, 500);
    }
    const body = await c.req.json<{ url?: string; dialect?: string }>().catch(() => ({} as { url?: string; dialect?: string }));
    const rawUrl = body.url?.trim();
    if (!rawUrl) {
      return c.json({ error: 'Connection URL is required' }, 400);
    }

    const encryptionKey = deps.getEncryptionKey();
    const encryptedUrl = encryptSecret(rawUrl, encryptionKey);
    const maskedUrl = maskConnectionUrl(rawUrl);

    let host: string | null = null;
    let port: number | null = null;
    let databaseName: string | null = null;
    let username: string | null = null;
    try {
      const parsed = new URL(rawUrl);
      host = parsed.hostname || null;
      port = parsed.port ? Number(parsed.port) : null;
      databaseName = parsed.pathname.replace(/^\//, '') || null;
      username = parsed.username || null;
    } catch {
      // Keep nullable parsed metadata if URL format is non-standard
    }

    const user = c.get('user') as { id: string } | undefined;
    const now = new Date();
    await appDb.db
      .insert(dwhConnectionSettings)
      .values({
        id: DEFAULT_CONNECTION_ID,
        dialect: body.dialect?.trim() || 'postgres',
        host,
        port,
        databaseName,
        username,
        encryptedUrl,
        maskedUrl,
        updatedBy: user?.id ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: dwhConnectionSettings.id,
        set: {
          dialect: body.dialect?.trim() || 'postgres',
          host,
          port,
          databaseName,
          username,
          encryptedUrl,
          maskedUrl,
          updatedBy: user?.id ?? null,
          updatedAt: now,
        },
      });

    return c.json({
      configured: true,
      dialect: body.dialect?.trim() || 'postgres',
      host,
      port,
      databaseName,
      username,
      maskedUrl,
      updatedAt: now,
    });
  });

  const createDynamicDwhClient = (url: string): DwhClient => {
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
  };

  const resolveActiveDwhClient = async (): Promise<DwhClient> => {
    const appDb = deps.getAppDb();
    if (!appDb) return deps.dwhClient;
    const rows = await appDb.db
      .select()
      .from(dwhConnectionSettings)
      .where(eq(dwhConnectionSettings.id, DEFAULT_CONNECTION_ID));
    const row = rows[0];
    if (!row?.encryptedUrl) return deps.dwhClient;
    const url = decryptSecret(row.encryptedUrl, deps.getEncryptionKey());
    return createDynamicDwhClient(url);
  };

  app.post('/api/settings/dwh-connection/test', deps.requireAuth, requireAdmin, async (c) => {
    try {
      const client = await resolveActiveDwhClient();
      const ok = await client.ping();
      return c.json({ ok, message: ok ? 'Connection succeeded' : 'Connection failed' });
    } catch (err) {
      return c.json(
        { ok: false, message: err instanceof Error ? err.message : 'Connection failed' },
        502
      );
    }
  });

  app.post('/api/settings/dwh-connection/sync', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) {
      return c.json({ error: 'App DB not configured' }, 500);
    }

    const body = await c.req
      .json<{ tables?: IntrospectedTable[] }>()
      .catch(() => ({} as { tables?: IntrospectedTable[] }));

    let introspectedTables: IntrospectedTable[] = [];
    let activeClient: DwhClient | null = null;
    if (Array.isArray(body.tables) && body.tables.length > 0) {
      introspectedTables = body.tables;
    } else {
      activeClient = await resolveActiveDwhClient();
      const result = await activeClient.executeQuery(`
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
        ORDER BY table_name, ordinal_position
      `);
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
      introspectedTables = Array.from(byTable.values());
    }

    const current = await listMdlModelsWithStatus(appDb);
    const merged = mergeIntrospectedSchema(current.models, introspectedTables);
    await saveModelsWithStatusToAppDb(appDb, merged.models);

    let relationshipsAdded = 0;
    if (activeClient) {
      try {
        const fkResult = await activeClient.executeQuery(`
          SELECT
            tc.constraint_name,
            kcu.table_name AS from_table,
            kcu.column_name AS from_column,
            ccu.table_name AS to_table,
            ccu.column_name AS to_column
          FROM information_schema.table_constraints AS tc
          JOIN information_schema.key_column_usage AS kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          JOIN information_schema.constraint_column_usage AS ccu
            ON ccu.constraint_name = tc.constraint_name
            AND ccu.table_schema = tc.table_schema
          WHERE tc.constraint_type = 'FOREIGN KEY'
            AND tc.table_schema = 'public'
        `);
        const now = new Date();
        for (const row of fkResult.rows) {
          const fromModel = String(row.from_table ?? '');
          const fromColumn = String(row.from_column ?? '');
          const toModel = String(row.to_table ?? '');
          const toColumn = String(row.to_column ?? '');
          if (!fromModel || !fromColumn || !toModel || !toColumn) continue;
          const relName = `${fromModel}_${fromColumn}_to_${toModel}`;
          await appDb.db
            .insert(mdlRelationships)
            .values({
              id: relName,
              name: relName,
              fromModel,
              fromColumn,
              toModel,
              toColumn,
              cardinality: 'MANY_TO_ONE',
              description: `Auto-detected foreign key (${fromModel}.${fromColumn} → ${toModel}.${toColumn})`,
              updatedAt: now,
            })
            .onConflictDoNothing();
          relationshipsAdded += 1;
        }
        if (relationshipsAdded > 0) {
          invalidateMdlRegistryCache();
        }
      } catch {
        // Ignore FK introspection errors if DB user lacks constraint metadata privileges
      }
    }

    return c.json({
      summary: { ...merged.summary, relationshipsAdded },
      models: merged.models,
    });
  });

  app.get('/api/mdl', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) {
      return c.json({ error: 'App DB not configured' }, 500);
    }
    const data = await listMdlModelsWithStatus(appDb);
    return c.json(data);
  });

  app.patch('/api/mdl/models/:name', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    const modelName = c.req.param('name');
    const body = await c.req.json<{ description?: string }>().catch(() => ({} as { description?: string }));

    await appDb.db
      .update(mdlModels)
      .set({ description: body.description ?? null, updatedAt: new Date() })
      .where(eq(mdlModels.name, modelName));
    invalidateMdlRegistryCache();
    return c.json({ ok: true, name: modelName });
  });

  app.patch('/api/mdl/models/:name/columns/:colName', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    const modelName = c.req.param('name');
    const colName = c.req.param('colName');
    const body = await c.req
      .json<{ description?: string; exposed?: boolean }>()
      .catch(() => ({} as { description?: string; exposed?: boolean }));

    const updateSet: { description?: string | null; exposed?: boolean; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body.description !== undefined) updateSet.description = body.description;
    if (body.exposed !== undefined) updateSet.exposed = Boolean(body.exposed);

    await appDb.db
      .update(mdlColumns)
      .set(updateSet)
      .where(and(eq(mdlColumns.modelName, modelName), eq(mdlColumns.name, colName)));
    invalidateMdlRegistryCache();
    return c.json({ ok: true, modelName, colName });
  });

  app.delete('/api/mdl/models/:name/columns/:colName', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    const modelName = c.req.param('name');
    const colName = c.req.param('colName');
    await appDb.db
      .delete(mdlColumns)
      .where(and(eq(mdlColumns.modelName, modelName), eq(mdlColumns.name, colName)));
    invalidateMdlRegistryCache();
    return c.json({ ok: true });
  });

  app.post('/api/mdl/models/:name/metrics', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    const modelName = c.req.param('name');
    const body = await c.req
      .json<{ name?: string; expression?: string; description?: string }>()
      .catch(() => ({} as { name?: string; expression?: string; description?: string }));

    const metricName = body.name?.trim();
    const expression = body.expression?.trim();
    if (!metricName || !expression) {
      return c.json({ error: 'Metric name and expression are required' }, 400);
    }

    const id = `${modelName}.${metricName}`;
    const existing = await appDb.db.select().from(mdlMetrics).where(eq(mdlMetrics.id, id));
    if (existing.length > 0) {
      return c.json({ error: `Metric "${metricName}" already exists on "${modelName}"` }, 409);
    }

    await appDb.db.insert(mdlMetrics).values({
      id,
      modelName,
      name: metricName,
      expression,
      description: body.description?.trim() ?? null,
      updatedAt: new Date(),
    });
    invalidateMdlRegistryCache();
    return c.json({ ok: true, id, name: metricName, expression }, 201);
  });

  app.delete('/api/mdl/models/:name/metrics/:metricName', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    await deleteMdlMetric(appDb, c.req.param('name'), c.req.param('metricName'));
    return c.json({ ok: true });
  });

  app.post('/api/mdl/relationships', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    const body = await c.req
      .json<{
        name?: string;
        from?: { model: string; column: string };
        to?: { model: string; column: string };
        cardinality?: MdlCardinality;
        description?: string;
      }>()
      .catch(() => ({} as any));

    const name = body.name?.trim();
    const cardinality = body.cardinality?.trim();
    if (!name || !body.from?.model || !body.from?.column || !body.to?.model || !body.to?.column) {
      return c.json({ error: 'Relationship name, from, and to endpoints are required' }, 400);
    }
    if (!cardinality || !VALID_CARDINALITIES.has(cardinality)) {
      return c.json({ error: 'Invalid cardinality' }, 400);
    }

    const current = await listMdlModelsWithStatus(appDb);
    const modelMap = new Map(current.models.map((m) => [m.name, m]));
    const fromModel = modelMap.get(body.from.model);
    const toModel = modelMap.get(body.to.model);
    if (!fromModel?.columns.some((col) => col.name === body.from!.column)) {
      return c.json({ error: `Invalid from endpoint: ${body.from.model}.${body.from.column}` }, 400);
    }
    if (!toModel?.columns.some((col) => col.name === body.to!.column)) {
      return c.json({ error: `Invalid to endpoint: ${body.to.model}.${body.to.column}` }, 400);
    }

    const id = name;
    await appDb.db
      .insert(mdlRelationships)
      .values({
        id,
        name,
        fromModel: body.from.model,
        fromColumn: body.from.column,
        toModel: body.to.model,
        toColumn: body.to.column,
        cardinality,
        description: body.description?.trim() ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: mdlRelationships.name,
        set: {
          fromModel: body.from.model,
          fromColumn: body.from.column,
          toModel: body.to.model,
          toColumn: body.to.column,
          cardinality,
          description: body.description?.trim() ?? null,
          updatedAt: new Date(),
        },
      });
    invalidateMdlRegistryCache();
    return c.json({ ok: true, name }, 201);
  });

  app.delete('/api/mdl/relationships/:name', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    await deleteMdlRelationship(appDb, c.req.param('name'));
    return c.json({ ok: true });
  });

  app.post('/api/mdl/auto-enrich', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    if (!deps.resolveLlm) {
      return c.json({ error: 'LLM provider not configured' }, 500);
    }

    const body = await c.req
      .json<{ modelName?: string }>()
      .catch(() => ({} as { modelName?: string }));

    const current = await listMdlModelsWithStatus(appDb);
    const targets = current.models.filter((m) => {
      if (body.modelName && m.name !== body.modelName) return false;
      const missingDesc = !m.description || m.description.trim().length === 0;
      const missingMetrics = !m.metrics || m.metrics.length === 0;
      return missingDesc || missingMetrics;
    });

    if (targets.length === 0) {
      return c.json({
        enrichedModels: 0,
        metricsAdded: 0,
        message: 'Semua tabel sudah memiliki deskripsi dan metrik.',
      });
    }

    const llm = deps.resolveLlm();
    let enrichedModels = 0;
    let metricsAdded = 0;
    const now = new Date();

    for (const model of targets) {
      const colList = model.columns
        .map((col) => `- ${col.name} (${col.type})`)
        .join('\n');
      const prompt = [
        `Kamu adalah data architect DWH Indonesia. Buat deskripsi bisnis singkat (Bahasa Indonesia) dan saran metrik KPI SQL untuk tabel berikut.`,
        `Tabel: ${model.name}`,
        `Kolom:\n${colList}`,
        `Jawab HANYA JSON valid tanpa markdown fence dengan bentuk:`,
        `{"description":"...","columns":[{"name":"...","description":"..."}],"metrics":[{"name":"snake_case","expression":"SUM(...)","description":"..."}]}`,
        `Jika tabel dimensi (dim_*), metrics boleh array kosong [].`,
      ].join('\n\n');

      try {
        const raw = await llm.generateSQL(prompt, 'Return strict JSON only.', []);
        const cleaned = stripMarkdownFences(raw).trim();
        const parsed = JSON.parse(cleaned) as {
          description?: string;
          columns?: Array<{ name: string; description?: string }>;
          metrics?: Array<{ name: string; expression: string; description?: string }>;
        };

        let touched = false;
        if ((!model.description || model.description.trim().length === 0) && parsed.description?.trim()) {
          await appDb.db
            .update(mdlModels)
            .set({ description: parsed.description.trim(), updatedAt: now })
            .where(eq(mdlModels.name, model.name));
          touched = true;
        }

        if (Array.isArray(parsed.columns)) {
          const existingCols = new Map(model.columns.map((col) => [col.name.toLowerCase(), col]));
          for (const pc of parsed.columns) {
            const existing = existingCols.get(pc.name.toLowerCase());
            if (existing && (!existing.description || existing.description.trim().length === 0) && pc.description?.trim()) {
              await appDb.db
                .update(mdlColumns)
                .set({ description: pc.description.trim(), updatedAt: now })
                .where(and(eq(mdlColumns.modelName, model.name), eq(mdlColumns.name, existing.name)));
              touched = true;
            }
          }
        }

        if ((!model.metrics || model.metrics.length === 0) && Array.isArray(parsed.metrics)) {
          for (const pm of parsed.metrics) {
            const mName = pm.name?.trim();
            const mExpr = pm.expression?.trim();
            if (!mName || !mExpr) continue;
            await appDb.db
              .insert(mdlMetrics)
              .values({
                id: `${model.name}.${mName}`,
                modelName: model.name,
                name: mName,
                expression: mExpr,
                description: pm.description?.trim() ?? null,
                updatedAt: now,
              })
              .onConflictDoNothing();
            metricsAdded += 1;
            touched = true;
          }
        }

        if (touched) enrichedModels += 1;
      } catch {
        // Continue enriching remaining tables if one LLM response fails to parse
      }
    }

    if (enrichedModels > 0 || metricsAdded > 0) {
      invalidateMdlRegistryCache();
    }

    return c.json({ enrichedModels, metricsAdded });
  });
}
