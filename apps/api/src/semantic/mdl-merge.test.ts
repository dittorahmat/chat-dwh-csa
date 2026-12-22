import { describe, expect, test } from 'bun:test';
import { mergeIntrospectedSchema } from './mdl-merge';

describe('semantic/mdl-merge', () => {
  test('adds new tables and columns while preserving existing metadata', () => {
    const existing = [
      {
        name: 'fact_penjualan',
        table: 'fact_penjualan',
        description: 'Transaksi penjualan harian',
        columns: [
          {
            name: 'omzet_bersih',
            type: 'numeric',
            description: 'Omzet setelah retur',
            exposed: true,
            primaryKey: false,
          },
          {
            name: 'hpp_internal',
            type: 'numeric',
            description: 'Rahasia margin',
            exposed: false,
            primaryKey: false,
          },
        ],
        metrics: [
          {
            name: 'total_omzet',
            expression: 'SUM(omzet_bersih)',
            description: 'Total omzet bersih',
          },
        ],
      },
    ];

    const live = [
      {
        name: 'fact_penjualan',
        columns: [
          { name: 'omzet_bersih', type: 'numeric(18,2)' },
          { name: 'tanggal', type: 'date' },
        ],
      },
      {
        name: 'dim_cabang',
        columns: [{ name: 'cabang_id', type: 'integer', primaryKey: true }],
      },
    ];

    const { models, summary } = mergeIntrospectedSchema(existing, live);

    expect(summary).toEqual({
      modelsAdded: 1,
      columnsAdded: 2,
      columnsOrphaned: 1,
      columnsRestored: 0,
    });

    const fact = models.find((m) => m.table === 'fact_penjualan');
    expect(fact?.description).toBe('Transaksi penjualan harian');
    expect(fact?.metrics).toHaveLength(1);
    expect(fact?.columns.find((c) => c.name === 'omzet_bersih')?.description).toBe(
      'Omzet setelah retur'
    );
    expect(fact?.columns.find((c) => c.name === 'omzet_bersih')?.type).toBe('numeric(18,2)');
    expect(fact?.columns.find((c) => c.name === 'hpp_internal')?.orphaned).toBe(true);
    expect(fact?.columns.find((c) => c.name === 'hpp_internal')?.exposed).toBe(false);
    expect(fact?.columns.find((c) => c.name === 'tanggal')?.orphaned).toBe(false);
  });

  test('restores previously orphaned column if it reappears in live schema', () => {
    const existing = [
      {
        name: 'dim_sku',
        table: 'dim_sku',
        columns: [
          { name: 'sku_code', type: 'text', orphaned: true, description: 'Kode SKU' },
        ],
      },
    ];
    const live = [{ name: 'dim_sku', columns: [{ name: 'sku_code', type: 'varchar' }] }];

    const { models, summary } = mergeIntrospectedSchema(existing, live);
    expect(summary.columnsRestored).toBe(1);
    expect(models[0].columns[0].orphaned).toBe(false);
    expect(models[0].columns[0].description).toBe('Kode SKU');
  });
});
