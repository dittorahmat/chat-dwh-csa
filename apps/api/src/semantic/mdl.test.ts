import { describe, expect, test } from 'bun:test';
import {
  loadMdlFromDir,
  parseMdlModelsYaml,
  parseMdlRelationshipsYaml,
  validateMdlRegistry,
} from './mdl';
import { buildSlicerConditions } from '../dashboard/slicer';

describe('MDL Schema & Cross-Reference Validator', () => {
  test('parses valid models YAML and validates cross-module relationships', () => {
    const salesYaml = `
models:
  - name: fact_penjualan
    table: fact_penjualan
    columns:
      - name: penjualan_id
        type: integer
        primary_key: true
      - name: cabang_id
        type: integer
      - name: omzet_bersih
        type: numeric
      - name: internal_cost
        type: numeric
        exposed: false
    metrics:
      - name: total_omzet_bersih
        expression: "SUM(fact_penjualan.omzet_bersih)"
`;

    const dimYaml = `
models:
  - name: dim_cabang
    table: dim_cabang
    columns:
      - name: cabang_id
        type: integer
        primary_key: true
      - name: nama_cabang
        type: text
`;

    const relYaml = `
relationships:
  - name: penjualan_to_cabang
    from:
      model: fact_penjualan
      column: cabang_id
    to:
      model: dim_cabang
      column: cabang_id
    cardinality: MANY_TO_ONE
`;

    const models = [...parseMdlModelsYaml(salesYaml), ...parseMdlModelsYaml(dimYaml)];
    const relationships = parseMdlRelationshipsYaml(relYaml);
    const registry = validateMdlRegistry(models, relationships);

    expect(registry.models.size).toBe(2);
    expect(registry.relationships).toHaveLength(1);
    expect(registry.exposedColumnsByTable.get('fact_penjualan')?.has('omzet_bersih')).toBe(true);
    expect(registry.exposedColumnsByTable.get('fact_penjualan')?.has('internal_cost')).toBe(false);
  });

  test('throws when relationship references unknown model', () => {
    const models = parseMdlModelsYaml(`
models:
  - name: fact_penjualan
    table: fact_penjualan
    columns:
      - name: cabang_id
        type: integer
`);
    const relationships = parseMdlRelationshipsYaml(`
relationships:
  - name: bad_rel
    from:
      model: fact_penjualan
      column: cabang_id
    to:
      model: dim_missing
      column: cabang_id
    cardinality: MANY_TO_ONE
`);

    expect(() => validateMdlRegistry(models, relationships)).toThrow(
      'unknown to.model "dim_missing"'
    );
  });

  test('throws when relationship references unknown column', () => {
    const models = parseMdlModelsYaml(`
models:
  - name: fact_penjualan
    table: fact_penjualan
    columns:
      - name: cabang_id
        type: integer
  - name: dim_cabang
    table: dim_cabang
    columns:
      - name: cabang_id
        type: integer
`);
    const relationships = parseMdlRelationshipsYaml(`
relationships:
  - name: bad_col_rel
    from:
      model: fact_penjualan
      column: wrong_col
    to:
      model: dim_cabang
      column: cabang_id
    cardinality: MANY_TO_ONE
`);

    expect(() => validateMdlRegistry(models, relationships)).toThrow(
      'unknown column "fact_penjualan.wrong_col"'
    );
  });

  test('production fact_* models include a date column for slicer compatibility', () => {
    const registry = loadMdlFromDir(import.meta.dir);
    for (const [name, model] of registry.models) {
      if (!name.startsWith('fact_')) continue;
      const hasDateCol = model.columns.some(
        (c) => c.type === 'date' && ['tanggal', 'tanggal_snapshot', 'tanggal_po'].includes(c.name)
      );
      expect(hasDateCol).toBe(true);
    }
  });

  test('production fact_* models with divisi_id are supported by slicer.ts', () => {
    const registry = loadMdlFromDir(import.meta.dir);
    for (const [name, model] of registry.models) {
      if (!name.startsWith('fact_')) continue;
      const hasDivisiId = model.columns.some((c) => c.name === 'divisi_id');
      if (!hasDivisiId) continue;
      const conditions = buildSlicerConditions({ divisi: 'FMCG' }, `SELECT * FROM ${model.table}`);
      expect(conditions.some((c) => c.includes('dim_divisi'))).toBe(true);
    }
  });
});
