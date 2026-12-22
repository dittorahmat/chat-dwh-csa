import { describe, expect, test } from 'bun:test';
import { createAppDb } from '../db/app-db';
import {
  deleteMdlMetric,
  getCachedMdlRegistry,
  getMdlCacheVersion,
  invalidateMdlRegistryCache,
  saveModelsWithStatusToAppDb,
} from './mdl-store';

describe('semantic/mdl-store', () => {
  test('falls back to default YAML MDL when App DB is empty', async () => {
    const appDb = createAppDb(':memory:');
    invalidateMdlRegistryCache();
    const registry = await getCachedMdlRegistry(appDb);
    expect(registry.models.size).toBeGreaterThan(0);
  });

  test('saves models to App DB and invalidates cache immediately', async () => {
    const appDb = createAppDb(':memory:');
    invalidateMdlRegistryCache();
    const v0 = getMdlCacheVersion();

    await saveModelsWithStatusToAppDb(appDb, [
      {
        name: 'fact_test',
        table: 'fact_test',
        description: 'Tabel uji',
        columns: [
          { name: 'id', type: 'integer', primaryKey: true, exposed: true, orphaned: false },
          { name: 'secret', type: 'text', exposed: false, orphaned: false },
          { name: 'old_col', type: 'text', exposed: true, orphaned: true },
        ],
        metrics: [
          { name: 'total_rows', expression: 'COUNT(*)', description: 'Jumlah baris' },
        ],
      },
    ]);

    expect(getMdlCacheVersion()).toBeGreaterThan(v0);

    const registry = await getCachedMdlRegistry(appDb);
    expect(registry.models.has('fact_test')).toBe(true);
    const exposed = registry.exposedColumnsByTable.get('fact_test');
    expect(exposed?.has('id')).toBe(true);
    expect(exposed?.has('secret')).toBe(false);
    // Orphaned columns must not be exposed to chatbot SQL
    expect(exposed?.has('old_col')).toBe(false);

    await deleteMdlMetric(appDb, 'fact_test', 'total_rows');
    const updated = await getCachedMdlRegistry(appDb);
    expect(updated.models.get('fact_test')?.metrics).toHaveLength(0);
  });
});
