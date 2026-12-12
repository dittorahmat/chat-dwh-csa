import { describe, expect, it } from 'bun:test';
import {
  extractYamlFromResponse,
  formatSchemaForPrompt,
  generateMdlDraft,
  parseCliArgs,
  parseDdlColumns,
} from './mdl-draft';
import { parseMdlModelsYaml } from '../semantic/mdl';
import type { LLMProvider } from '../llm/provider';

describe('mdl-draft CLI helpers', () => {
  it('parseCliArgs parses --table, --ddl, --out, and --schema', () => {
    expect(parseCliArgs(['--table', 'fact_penjualan'])).toEqual({
      table: 'fact_penjualan',
      schema: 'public',
      ddl: undefined,
      out: undefined,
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
});
