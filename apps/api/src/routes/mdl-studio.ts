import type { Hono, MiddlewareHandler } from 'hono';
import type { AppDb } from '../db/app-db';
import {
  getDwhConnectionInfo,
  introspectDwhSchema,
  saveDwhConnection,
  testDwhConnection,
} from '../settings/dwh-connection';
import {
  applyModelEnrichment,
  createMdlMetric,
  deleteMdlColumn,
  deleteMdlMetric,
  deleteMdlRelationship,
  listMdlModelsWithStatus,
  syncMdlSchema,
  updateMdlColumn,
  updateMdlModelDescription,
  upsertMdlRelationship,
} from '../semantic/mdl-store';
import type { IntrospectedTable } from '../semantic/mdl-merge';
import type { MdlCardinality } from '../semantic/mdl';
import type { DwhClient } from '../app';
import { enrichModelWithLlm, type LLMProvider } from '../llm/provider';

export interface MdlStudioRouteDeps {
  requireAuth: MiddlewareHandler;
  getAppDb: () => AppDb | undefined;
  dwhClient: DwhClient;
  resolveLlm?: () => LLMProvider;
  getEncryptionKey: () => string;
}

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
    const info = await getDwhConnectionInfo(deps.getAppDb());
    return c.json(info);
  });

  app.put('/api/settings/dwh-connection', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) {
      return c.json({ error: 'App DB not configured' }, 500);
    }
    const body = await c.req
      .json<{ url?: string; dialect?: string }>()
      .catch(() => ({} as { url?: string; dialect?: string }));
    const rawUrl = body.url?.trim();
    if (!rawUrl) {
      return c.json({ error: 'Connection URL is required' }, 400);
    }

    const user = c.get('user') as { id: string } | undefined;
    try {
      const info = await saveDwhConnection(appDb, {
        url: rawUrl,
        dialect: body.dialect,
        encryptionKey: deps.getEncryptionKey(),
        updatedBy: user?.id ?? null,
      });
      return c.json(info);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Unsupported dialect' },
        400
      );
    }
  });

  app.post('/api/settings/dwh-connection/test', deps.requireAuth, requireAdmin, async (c) => {
    try {
      const ok = await testDwhConnection(
        deps.getAppDb(),
        deps.dwhClient,
        deps.getEncryptionKey()
      );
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

    if (Array.isArray(body.tables) && body.tables.length > 0) {
      const result = await syncMdlSchema(appDb, body.tables, []);
      return c.json(result);
    }

    const introspected = await introspectDwhSchema(
      appDb,
      deps.dwhClient,
      deps.getEncryptionKey()
    );
    const result = await syncMdlSchema(appDb, introspected.tables, introspected.foreignKeys);
    return c.json(result);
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
    const body = await c.req
      .json<{ description?: string }>()
      .catch(() => ({} as { description?: string }));

    await updateMdlModelDescription(appDb, modelName, body.description);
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

    await updateMdlColumn(appDb, modelName, colName, body);
    return c.json({ ok: true, modelName, colName });
  });

  app.delete('/api/mdl/models/:name/columns/:colName', deps.requireAuth, requireAdmin, async (c) => {
    const appDb = deps.getAppDb();
    if (!appDb) return c.json({ error: 'App DB not configured' }, 500);
    await deleteMdlColumn(appDb, c.req.param('name'), c.req.param('colName'));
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

    const result = await createMdlMetric(appDb, modelName, {
      name: metricName,
      expression,
      description: body.description,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }
    return c.json(result, 201);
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
      .catch(() => ({} as {
        name?: string;
        from?: { model: string; column: string };
        to?: { model: string; column: string };
        cardinality?: MdlCardinality;
        description?: string;
      }));

    const name = body.name?.trim();
    const cardinality = body.cardinality?.trim();
    if (!name || !cardinality || !body.from?.model || !body.from?.column || !body.to?.model || !body.to?.column) {
      return c.json({ error: 'Relationship name, from, and to endpoints are required' }, 400);
    }

    const result = await upsertMdlRelationship(appDb, {
      name,
      from: body.from,
      to: body.to,
      cardinality,
      description: body.description,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }
    return c.json(result, 201);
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

    for (const model of targets) {
      try {
        const suggestion = await enrichModelWithLlm(llm, model);
        const applied = await applyModelEnrichment(appDb, model, suggestion);
        if (applied.touched) enrichedModels += 1;
        metricsAdded += applied.metricsAdded;
      } catch {
        // Continue enriching remaining tables if one LLM response fails to parse
      }
    }

    return c.json({ enrichedModels, metricsAdded });
  });
}
