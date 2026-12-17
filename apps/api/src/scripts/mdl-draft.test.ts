import { describe, expect, it } from 'bun:test';
import {
  detectDialect,
  extractYamlFromResponse,
  formatSchemaForPrompt,
  generateMdlDraft,
  parseCliArgs,
  parseDdlColumns,
} from './mdl-draft';
import { parseMdlModelsYaml } from '../semantic/mdl';
import type { LLMProvider } from '../llm/provider';

describe('mdl-draft CLI helpers', () => {
  it('parseCliArgs parses --table, --ddl, --out, --schema, and --dialect', () => {
    expect(parseCliArgs(['--table', 'fact_penjualan'])).toEqual({
      table: 'fact_penjualan',
    });
    expect(parseCliArgs(['--table', 'fact_penjualan', '--dialect', 'mysql', '--schema', 'analytics'])).toEqual({
      table: 'fact_penjualan',
      dialect: 'mysql',
      schema: 'analytics',
    });

    expect(
      parseCliArgs([
        '--ddl',
        'schema.sql',
        '--table',
        'dim_produk',
        '--out',
        'apps/api/src/semantic/models/produk.yml',
        '--schema',
        'dwh',
      ])
    ).toEqual({
      ddl: 'schema.sql',
      table: 'dim_produk',
      out: 'apps/api/src/semantic/models/produk.yml',
      schema: 'dwh',
    });
  });

  it('parseCliArgs throws when neither --table nor --ddl is provided', () => {
    expect(() => parseCliArgs([])).toThrow();
  });

  it('parseDdlColumns extracts table name, column names, types, and primary keys', () => {
    const ddl = `
      CREATE TABLE IF NOT EXISTS public.dim_promo (
        promo_id INTEGER PRIMARY KEY,
        nama_promo VARCHAR(100) NOT NULL,
        diskon_persen NUMERIC(5,2),
        tanggal_mulai DATE
      );
    `;
    const parsed = parseDdlColumns(ddl);
    expect(parsed.tableName).toBe('dim_promo');
    expect(parsed.columns).toEqual([
      { name: 'promo_id', type: 'integer', primaryKey: true },
      { name: 'nama_promo', type: 'varchar(100)', primaryKey: false },
      { name: 'diskon_persen', type: 'numeric(5,2)', primaryKey: false },
      { name: 'tanggal_mulai', type: 'date', primaryKey: false },
    ]);
  });

  it('formatSchemaForPrompt renders metadata-only schema summary', () => {
    const text = formatSchemaForPrompt({
      tableName: 'dim_promo',
      columns: [
        { name: 'promo_id', type: 'integer', primaryKey: true },
        { name: 'nama_promo', type: 'varchar(100)', primaryKey: false },
      ],
    });
    expect(text).toContain('Table: dim_promo');
    expect(text).toContain('promo_id (integer, PRIMARY KEY)');
    expect(text).toContain('nama_promo (varchar(100))');
  });

  it('extractYamlFromResponse strips markdown fences and validates against parseMdlModelsYaml', () => {
    const raw = [
      '```yaml',
      'models:',
      '  - name: dim_promo',
      '    table: dim_promo',
      '    description: Master data promo.',
      '    columns:',
      '      - name: promo_id',
      '        type: integer',
      '        primary_key: true',
      '      - name: nama_promo',
      '        type: varchar',
      '```',
    ].join('\n');

    const yaml = extractYamlFromResponse(raw);
    const models = parseMdlModelsYaml(yaml);
    expect(models).toHaveLength(1);
    expect(models[0]?.name).toBe('dim_promo');
    expect(models[0]?.columns[0]?.primaryKey).toBe(true);
  });

  it('generateMdlDraft uses metadata-only fetchColumns and LLMProvider without touching row data', async () => {
    let capturedQuestion = '';
    const mockProvider: LLMProvider = {
      async generateSQL(question) {
        capturedQuestion = question;
        return `\`\`\`yaml
models:
  - name: dim_promo
    table: dim_promo
    description: Master promo penjualan.
    columns:
      - name: promo_id
        type: integer
        primary_key: true
      - name: nama_promo
        type: varchar
\`\`\``;
      },
      async summarizeResult() {
        return '';
      },
    };

    const yaml = await generateMdlDraft({
      table: 'dim_promo',
      schema: 'public',
      llmProvider: mockProvider,
      fetchColumns: async (table, schema) => {
        expect(table).toBe('dim_promo');
        expect(schema).toBe('public');
        return [
          { name: 'promo_id', type: 'integer', primaryKey: true },
          { name: 'nama_promo', type: 'varchar', primaryKey: false },
        ];
      },
    });

    expect(capturedQuestion).toContain('Table: dim_promo');
    expect(capturedQuestion).toContain('promo_id (integer, PRIMARY KEY)');
    const models = parseMdlModelsYaml(yaml);
    expect(models[0]?.name).toBe('dim_promo');
  });

  it('detectDialect infers DBMS from DATABASE_URL or explicit --dialect', () => {
    expect(detectDialect('postgresql://user:pass@localhost:5432/dwh')).toBe('postgres');
    expect(detectDialect('mysql://user:pass@localhost:3306/dwh')).toBe('mysql');
    expect(detectDialect('sqlite://./local.db')).toBe('sqlite');
    expect(detectDialect('mssql://user:pass@localhost:1433/dwh')).toBe('mssql');
    expect(detectDialect('postgres://localhost/db', 'sqlite')).toBe('sqlite');
  });

  it('parseDdlColumns supports MySQL backticks/KEYs and MSSQL bracketed identifiers', () => {
    const mysqlDdl = `
      CREATE TABLE \`dwh\`.\`dim_cabang\` (
        \`cabang_id\` INT NOT NULL,
        \`nama_cabang\` VARCHAR(100),
        PRIMARY KEY (\`cabang_id\`),
        KEY \`idx_nama\` (\`nama_cabang\`)
      );
    `;
    const mysqlParsed = parseDdlColumns(mysqlDdl);
    expect(mysqlParsed.tableName).toBe('dim_cabang');
    expect(mysqlParsed.columns).toEqual([
      { name: 'cabang_id', type: 'int', primaryKey: true },
      { name: 'nama_cabang', type: 'varchar(100)', primaryKey: false },
    ]);

    const mssqlDdl = `
      CREATE TABLE [dbo].[dim_salesman] (
        [salesman_id] INT PRIMARY KEY,
        [nama] NVARCHAR(120)
      );
    `;
    const mssqlParsed = parseDdlColumns(mssqlDdl);
    expect(mssqlParsed.tableName).toBe('dim_salesman');
    expect(mssqlParsed.columns).toEqual([
      { name: 'salesman_id', type: 'int', primaryKey: true },
      { name: 'nama', type: 'nvarchar(120)', primaryKey: false },
    ]);
  });
});
