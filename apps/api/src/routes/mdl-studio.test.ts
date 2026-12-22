import { describe, expect, test } from 'bun:test';
import { createApp } from '../app';
import { createAppDb } from '../db/app-db';

describe('routes/mdl-studio', () => {
  const makeApp = (role?: string) => {
    const appDb = createAppDb(':memory:');
    const mockDwh = {
      ping: async () => true,
      executeQuery: async () => ({
        columns: ['table_name', 'column_name', 'data_type'],
        rows: [
          { table_name: 'fact_sales', column_name: 'id', data_type: 'integer' },
          { table_name: 'fact_sales', column_name: 'omzet', data_type: 'numeric' },
          { table_name: 'dim_branch', column_name: 'id', data_type: 'integer' },
        ],
      }),
    };
    const auth = {
      api: {
        getSession: async () =>
          role ? { user: { id: 'u1', role }, session: { id: 's1' } } : null,
      },
    } as any;

    return createApp(mockDwh, undefined, {
      appDb,
      auth,
      env: { SETTINGS_ENCRYPTION_KEY: 'test-key-123' },
    });
  };

  test('returns 401 when unauthenticated', async () => {
    const app = makeApp(undefined);
    const res = await app.request('/api/mdl');
    expect(res.status).toBe(401);
  });

  test('returns 403 for non-admin users', async () => {
    const app = makeApp('user');
    const res = await app.request('/api/settings/dwh-connection');
    expect(res.status).toBe(403);
    const mdlRes = await app.request('/api/mdl');
    expect(mdlRes.status).toBe(403);
  });

  test('admin can save masked DWH connection, sync schema, add metric & relationship', async () => {
    const app = makeApp('admin');

    const putRes = await app.request('/api/settings/dwh-connection', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'postgres://admin:TopSecret@localhost:5432/csap' }),
    });
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { maskedUrl: string };
    expect(putJson.maskedUrl).not.toContain('TopSecret');
    expect(putJson.maskedUrl).toContain('********');

    const syncRes = await app.request('/api/settings/dwh-connection/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tables: [
          {
            name: 'fact_sales',
            columns: [
              { name: 'id', type: 'integer' },
              { name: 'omzet', type: 'numeric' },
            ],
          },
          {
            name: 'dim_branch',
            columns: [{ name: 'id', type: 'integer' }],
          },
        ],
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as { summary: { modelsAdded: number } };
    expect(syncJson.summary.modelsAdded).toBeGreaterThanOrEqual(2);

    const metricRes = await app.request('/api/mdl/models/fact_sales/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'total_omzet', expression: 'SUM(omzet)', description: 'Omzet' }),
    });
    expect(metricRes.status).toBe(201);

    const dupRes = await app.request('/api/mdl/models/fact_sales/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'total_omzet', expression: 'SUM(omzet)' }),
    });
    expect(dupRes.status).toBe(409);

    const relRes = await app.request('/api/mdl/relationships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'sales_to_branch',
        from: { model: 'fact_sales', column: 'id' },
        to: { model: 'dim_branch', column: 'id' },
        cardinality: 'MANY_TO_ONE',
      }),
    });
    expect(relRes.status).toBe(201);

    const badRelRes = await app.request('/api/mdl/relationships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'bad_rel',
        from: { model: 'fact_sales', column: 'nope' },
        to: { model: 'dim_branch', column: 'id' },
        cardinality: 'MANY_TO_ONE',
      }),
    });
    expect(badRelRes.status).toBe(400);
  });
});
