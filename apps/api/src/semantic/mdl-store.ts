import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/app-db';
import { mdlColumns, mdlMetrics, mdlModels, mdlRelationships } from '../db/schema';
import type { MdlCardinality, MdlModel, MdlRegistry, MdlRelationship } from './mdl';
import { loadMdlFromDir } from './mdl';
import type { MdlModelWithStatus } from './mdl-merge';

let cachedRegistry: MdlRegistry | null = null;
let cachedVersion = 0;

export function getMdlCacheVersion(): number {
  return cachedVersion;
}

export function invalidateMdlRegistryCache(): void {
  cachedRegistry = null;
  cachedVersion += 1;
}

function buildExposedColumnsByTable(models: MdlModel[]): Map<string, Set<string>> {
  const exposedColumnsByTable = new Map<string, Set<string>>();
  for (const model of models) {
    const exposed = new Set<string>();
    for (const col of model.columns) {
      if (col.exposed !== false) {
        exposed.add(col.name.toLowerCase());
      }
    }
    exposedColumnsByTable.set(model.table.toLowerCase(), exposed);
  }
  return exposedColumnsByTable;
}

function loadFallbackMdl(): MdlRegistry {
  try {
    return loadMdlFromDir(import.meta.dir);
  } catch {
    return {
      models: new Map(),
      relationships: [],
      exposedColumnsByTable: new Map(),
    };
  }
}

function groupRowsByModel<T extends { modelName: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.modelName) ?? [];
    list.push(row);
    map.set(row.modelName, list);
  }
  return map;
}

export async function loadMdlRegistryFromAppDb(appDb: AppDb): Promise<MdlRegistry> {
  const modelRows = await appDb.db.select().from(mdlModels);
  if (modelRows.length === 0) {
    return loadFallbackMdl();
  }

  const [colRows, metricRows, relRows] = await Promise.all([
    appDb.db.select().from(mdlColumns),
    appDb.db.select().from(mdlMetrics),
    appDb.db.select().from(mdlRelationships),
  ]);

  const colsByModel = groupRowsByModel(colRows);
  const metricsByModel = groupRowsByModel(metricRows);

  const modelsMap = new Map<string, MdlModel>();
  const modelsList: MdlModel[] = [];

  for (const row of modelRows) {
    const cols = (colsByModel.get(row.name) ?? []).filter((c) => !c.orphaned);
    const metrics = metricsByModel.get(row.name) ?? [];
    const model: MdlModel = {
      name: row.name,
      table: row.tableName,
      description: row.description ?? undefined,
      columns: cols.map((c) => ({
        name: c.name,
        type: c.dataType,
        description: c.description ?? undefined,
        exposed: Boolean(c.exposed),
        primaryKey: Boolean(c.primaryKey),
      })),
      metrics: metrics.map((m) => ({
        name: m.name,
        expression: m.expression,
        description: m.description ?? undefined,
      })),
    };
    modelsMap.set(model.name, model);
    modelsList.push(model);
  }

  const relationships: MdlRelationship[] = relRows.map((r) => ({
    name: r.name,
    from: { model: r.fromModel, column: r.fromColumn },
    to: { model: r.toModel, column: r.toColumn },
    cardinality: r.cardinality as MdlCardinality,
    description: r.description ?? undefined,
  }));

  return {
    models: modelsMap,
    relationships,
    exposedColumnsByTable: buildExposedColumnsByTable(modelsList),
  };
}

export async function getCachedMdlRegistry(appDb: AppDb): Promise<MdlRegistry> {
  if (cachedRegistry) {
    return cachedRegistry;
  }
  const loaded = await loadMdlRegistryFromAppDb(appDb);
  cachedRegistry = loaded;
  return loaded;
}

export async function saveModelsWithStatusToAppDb(
  appDb: AppDb,
  models: MdlModelWithStatus[]
): Promise<void> {
  const now = new Date();
  for (const model of models) {
    await appDb.db
      .insert(mdlModels)
      .values({
        name: model.name,
        tableName: model.table,
        description: model.description ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: mdlModels.name,
        set: {
          tableName: model.table,
          description: model.description ?? null,
          updatedAt: now,
        },
      });

    for (const col of model.columns) {
      const colId = `${model.name}.${col.name}`;
      await appDb.db
        .insert(mdlColumns)
        .values({
          id: colId,
          modelName: model.name,
          name: col.name,
          dataType: col.type,
          description: col.description ?? null,
          exposed: col.exposed !== false,
          primaryKey: Boolean(col.primaryKey),
          orphaned: Boolean(col.orphaned),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: mdlColumns.id,
          set: {
            dataType: col.type,
            description: col.description ?? null,
            exposed: col.exposed !== false,
            primaryKey: Boolean(col.primaryKey),
            orphaned: Boolean(col.orphaned),
            updatedAt: now,
          },
        });
    }

    if (model.metrics) {
      for (const metric of model.metrics) {
        const metricId = `${model.name}.${metric.name}`;
        await appDb.db
          .insert(mdlMetrics)
          .values({
            id: metricId,
            modelName: model.name,
            name: metric.name,
            expression: metric.expression,
            description: metric.description ?? null,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: mdlMetrics.id,
            set: {
              expression: metric.expression,
              description: metric.description ?? null,
              updatedAt: now,
            },
          });
      }
    }
  }
  invalidateMdlRegistryCache();
}

export async function listMdlModelsWithStatus(appDb: AppDb): Promise<{
  models: MdlModelWithStatus[];
  relationships: MdlRelationship[];
}> {
  const modelRows = await appDb.db.select().from(mdlModels);
  if (modelRows.length === 0) {
    const fallback = loadFallbackMdl();
    return {
      models: Array.from(fallback.models.values()).map((m) => ({
        ...m,
        columns: m.columns.map((c) => ({ ...c, orphaned: false })),
      })),
      relationships: fallback.relationships,
    };
  }

  const [colRows, metricRows, relRows] = await Promise.all([
    appDb.db.select().from(mdlColumns),
    appDb.db.select().from(mdlMetrics),
    appDb.db.select().from(mdlRelationships),
  ]);

  const colsByModel = groupRowsByModel(colRows);
  const metricsByModel = groupRowsByModel(metricRows);

  const models: MdlModelWithStatus[] = modelRows.map((row) => ({
    name: row.name,
    table: row.tableName,
    description: row.description ?? undefined,
    columns: (colsByModel.get(row.name) ?? []).map((c) => ({
      name: c.name,
      type: c.dataType,
      description: c.description ?? undefined,
      exposed: Boolean(c.exposed),
      primaryKey: Boolean(c.primaryKey),
      orphaned: Boolean(c.orphaned),
    })),
    metrics: (metricsByModel.get(row.name) ?? []).map((m) => ({
      name: m.name,
      expression: m.expression,
      description: m.description ?? undefined,
    })),
  }));

  const relationships: MdlRelationship[] = relRows.map((r) => ({
    name: r.name,
    from: { model: r.fromModel, column: r.fromColumn },
    to: { model: r.toModel, column: r.toColumn },
    cardinality: r.cardinality as MdlCardinality,
    description: r.description ?? undefined,
  }));

  return { models, relationships };
}

export async function deleteMdlMetric(
  appDb: AppDb,
  modelName: string,
  metricName: string
): Promise<boolean> {
  const id = `${modelName}.${metricName}`;
  await appDb.db.delete(mdlMetrics).where(eq(mdlMetrics.id, id));
  invalidateMdlRegistryCache();
  return true;
}

export async function deleteMdlRelationship(
  appDb: AppDb,
  relName: string
): Promise<boolean> {
  await appDb.db.delete(mdlRelationships).where(eq(mdlRelationships.name, relName));
  invalidateMdlRegistryCache();
  return true;
}
