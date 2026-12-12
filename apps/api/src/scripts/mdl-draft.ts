import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Pool } from 'pg';
import { stripMarkdownFences } from '../llm/openai-compatible';
import { createLLMProvider, type LLMProvider } from '../llm/provider';
import { parseMdlModelsYaml } from '../semantic/mdl';

export interface ColumnMetadata {
  name: string;
  type: string;
  primaryKey: boolean;
}

export interface TableSchemaMetadata {
  tableName: string;
  columns: ColumnMetadata[];
}

export interface CliArgs {
  table?: string;
  ddl?: string;
  out?: string;
  schema: string;
}

const MDL_DRAFT_SYSTEM_PROMPT = `You are a data warehouse semantic modeling assistant.
Given ONLY table and column metadata (no row data), generate a valid MDL YAML file matching this exact structure:

models:
  - name: <table_name>
    table: <table_name>
    description: <concise Indonesian or English description>
    columns:
      - name: <column_name>
        type: <data_type>
        primary_key: true # include only on primary key columns
        exposed: false # include only if column looks like PII, secret, or internal audit field

Rules:
- Output ONLY valid YAML (no prose before or after).
- Include every column from the provided metadata.
- Do not invent columns that are not in the metadata.`;

export function parseCliArgs(argv: string[]): CliArgs {
  const args: CliArgs = { schema: 'public' };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--table' && value) {
      args.table = value;
      i += 1;
    } else if (flag === '--ddl' && value) {
      args.ddl = value;
      i += 1;
    } else if (flag === '--out' && value) {
      args.out = value;
      i += 1;
    } else if (flag === '--schema' && value) {
      args.schema = value;
      i += 1;
    }
  }

  if (!args.table && !args.ddl) {
    throw new Error('Usage: bun run mdl:draft --table <table_name> [--schema public] [--out <file.yml>] OR --ddl <file.sql>');
  }

  return args;
}

export function parseDdlColumns(ddlText: string, fallbackTableName?: string): TableSchemaMetadata {
  const tableMatch = ddlText.match(
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w"]+\.)?["`]?(\w+)["`]?\s*\(([\s\S]*)\)\s*;?/i
  );
  if (!tableMatch) {
    throw new Error('Could not parse CREATE TABLE statement from DDL');
  }

  const tableName = fallbackTableName ?? tableMatch[1]!;
  const body = tableMatch[2]!;
  const tablePkCols = new Set<string>();

  const addPrimaryKeyColumns = (colList: string) => {
    for (const col of colList.split(',')) {
      tablePkCols.add(col.replace(/["`\s]/g, '').toLowerCase());
    }
  };

  const pkConstraintMatch = body.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i);
  if (pkConstraintMatch && !/^\s*\w+\s+\w+/i.test(pkConstraintMatch[0])) {
    addPrimaryKeyColumns(pkConstraintMatch[1]!);
  }

  const columns: ColumnMetadata[] = [];
  let depth = 0;
  let current = '';
  const parts: string[] = [];

  for (const ch of body) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  for (const part of parts) {
    if (/^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(part)) {
      const pkMatch = part.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (pkMatch) {
        addPrimaryKeyColumns(pkMatch[1]!);
      }
      continue;
    }

    const colMatch = part.match(/^["`]?(\w+)["`]?\s+([a-zA-Z0-9_]+(?:\s*\([^)]+\))?)/i);
    if (!colMatch) continue;

    const name = colMatch[1]!;
    const type = colMatch[2]!.replace(/\s+/g, '').toLowerCase();
    const inlinePk = /\bPRIMARY\s+KEY\b/i.test(part);
    columns.push({
      name,
      type,
      primaryKey: inlinePk || tablePkCols.has(name.toLowerCase()),
    });
  }

  if (columns.length === 0) {
    throw new Error(`No columns parsed from CREATE TABLE "${tableName}"`);
  }

  return { tableName, columns };
}

export function formatSchemaForPrompt(schema: TableSchemaMetadata): string {
  const lines = [`Table: ${schema.tableName}`, 'Columns:'];
  for (const col of schema.columns) {
    lines.push(`- ${col.name} (${col.type}${col.primaryKey ? ', PRIMARY KEY' : ''})`);
  }
  return lines.join('\n');
}

export function extractYamlFromResponse(raw: string): string {
  const cleaned = stripMarkdownFences(raw);

  // Validate against the canonical MDL parser before returning
  parseMdlModelsYaml(cleaned);
  return `${cleaned}\n`;
}

export async function fetchColumnsFromInformationSchema(
  tableName: string,
  schemaName: string,
  databaseUrl: string
): Promise<ColumnMetadata[]> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    // Metadata-only query: NEVER SELECT from DWH row data
    const result = await pool.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2
       ORDER BY ordinal_position`,
      [schemaName, tableName]
    );

    if (result.rows.length === 0) {
      throw new Error(`No columns found in information_schema.columns for ${schemaName}.${tableName}`);
    }

    return result.rows.map((row) => ({
      name: row.column_name,
      type: row.data_type,
      primaryKey: false,
    }));
  } finally {
    await pool.end();
  }
}

export interface GenerateMdlDraftOptions {
  table?: string;
  schema?: string;
  ddlText?: string;
  llmProvider?: LLMProvider;
  fetchColumns?: (table: string, schema: string) => Promise<ColumnMetadata[]>;
}

export async function generateMdlDraft(options: GenerateMdlDraftOptions): Promise<string> {
  const schemaName = options.schema ?? 'public';
  let tableSchema: TableSchemaMetadata;

  if (options.ddlText) {
    tableSchema = parseDdlColumns(options.ddlText, options.table);
  } else if (options.table) {
    const fetcher =
      options.fetchColumns ??
      ((tbl, sch) => {
        const dbUrl = process.env.DATABASE_URL;
        if (!dbUrl) {
          throw new Error('DATABASE_URL is required when --ddl is not provided');
        }
        return fetchColumnsFromInformationSchema(tbl, sch, dbUrl);
      });
    const columns = await fetcher(options.table, schemaName);
    tableSchema = { tableName: options.table, columns };
  } else {
    throw new Error('Either table or ddlText must be provided');
  }

  const provider = options.llmProvider ?? createLLMProvider();
  const prompt = formatSchemaForPrompt(tableSchema);
  const rawResponse = await provider.generateSQL(prompt, MDL_DRAFT_SYSTEM_PROMPT);
  return extractYamlFromResponse(rawResponse);
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const ddlText = args.ddl ? readFileSync(resolve(args.ddl), 'utf-8') : undefined;
  const yaml = await generateMdlDraft({
    table: args.table,
    schema: args.schema,
    ddlText,
  });

  const modelName = args.table ?? parseDdlColumns(ddlText!).tableName;
  const outPath = resolve(args.out ?? `apps/api/src/semantic/models/${modelName}.draft.yml`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, yaml, 'utf-8');
  console.log(`Draft MDL written to ${outPath}`);
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
