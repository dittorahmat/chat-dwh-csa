import { and, eq } from 'drizzle-orm';
import type { AppDb } from '../db/app-db';
import { mdlColumns, mdlMetrics, mdlModels, mdlRelationships } from '../db/schema';
import type { MdlCardinality, MdlModel, MdlRegistry, MdlRelationship } from './mdl';
import { loadMdlFromDir } from './mdl';
import { mergeIntrospectedSchema, type IntrospectedTable, type MdlModelWithStatus } from './mdl-merge';
import type { IntrospectedForeignKey } from '../settings/dwh-connection';

const VALID_CARDINALITIES = new Set<string>([
  'ONE_TO_ONE',
  'ONE_TO_MANY',
  'MANY_TO_ONE',
  'MANY_TO_MANY',
]);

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

export async function updateMdlModelDescription(
  appDb: AppDb,
  modelName: string,
  description: string | null | undefined
): Promise<void> {
  await appDb.db
    .update(mdlModels)
    .set({ description: description ?? null, updatedAt: new Date() })
    .where(eq(mdlModels.name, modelName));
  invalidateMdlRegistryCache();
}

export async function updateMdlColumn(
  appDb: AppDb,
  modelName: string,
  colName: string,
  patch: { description?: string; exposed?: boolean }
): Promise<void> {
  const updateSet: { description?: string | null; exposed?: boolean; updatedAt: Date } = {
    updatedAt: new Date(),
  };
  if (patch.description !== undefined) updateSet.description = patch.description;
  if (patch.exposed !== undefined) updateSet.exposed = Boolean(patch.exposed);

  await appDb.db
    .update(mdlColumns)
    .set(updateSet)
    .where(and(eq(mdlColumns.modelName, modelName), eq(mdlColumns.name, colName)));
  invalidateMdlRegistryCache();
}

export async function deleteMdlColumn(
  appDb: AppDb,
  modelName: string,
  colName: string
): Promise<void> {
  await appDb.db
    .delete(mdlColumns)
    .where(and(eq(mdlColumns.modelName, modelName), eq(mdlColumns.name, colName)));
  invalidateMdlRegistryCache();
}

export async function createMdlMetric(
  appDb: AppDb,
  modelName: string,
  metric: { name: string; expression: string; description?: string }
): Promise<{ ok: true; id: string; name: string; expression: string } | { ok: false; status: 409; error: string }> {
  const id = `${modelName}.${metric.name}`;
  const existing = await appDb.db.select().from(mdlMetrics).where(eq(mdlMetrics.id, id));
  if (existing.length > 0) {
    return {
      ok: false,
      status: 409,
      error: `Metric "${metric.name}" already exists on "${modelName}"`,
    };
  }
  await appDb.db.insert(mdlMetrics).values({
    id,
    modelName,
    name: metric.name,
    expression: metric.expression,
    description: metric.description?.trim() ?? null,
    updatedAt: new Date(),
  });
  invalidateMdlRegistryCache();
  return { ok: true, id, name: metric.name, expression: metric.expression };
}

export async function upsertMdlRelationship(
  appDb: AppDb,
  rel: {
    name: string;
    from: { model: string; column: string };
    to: { model: string; column: string };
    cardinality: string;
    description?: string;
  }
): Promise<{ ok: true; name: string } | { ok: false; status: 400; error: string }> {
  if (!VALID_CARDINALITIES.has(rel.cardinality)) {
    return { ok: false, status: 400, error: 'Invalid cardinality' };
  }

  const current = await listMdlModelsWithStatus(appDb);
  const modelMap = new Map(current.models.map((m) => [m.name, m]));
  const fromModel = modelMap.get(rel.from.model);
  const toModel = modelMap.get(rel.to.model);
  if (!fromModel?.columns.some((col) => col.name === rel.from.column)) {
    return { ok: false, status: 400, error: `Invalid from endpoint: ${rel.from.model}.${rel.from.column}` };
  }
  if (!toModel?.columns.some((col) => col.name === rel.to.column)) {
    return { ok: false, status: 400, error: `Invalid to endpoint: ${rel.to.model}.${rel.to.column}` };
  }

  await appDb.db
    .insert(mdlRelationships)
    .values({
      id: rel.name,
      name: rel.name,
      fromModel: rel.from.model,
      fromColumn: rel.from.column,
      toModel: rel.to.model,
      toColumn: rel.to.column,
      cardinality: rel.cardinality,
      description: rel.description?.trim() ?? null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: mdlRelationships.name,
      set: {
        fromModel: rel.from.model,
        fromColumn: rel.from.column,
        toModel: rel.to.model,
        toColumn: rel.to.column,
        cardinality: rel.cardinality,
        description: rel.description?.trim() ?? null,
        updatedAt: new Date(),
      },
    });
  invalidateMdlRegistryCache();
  return { ok: true, name: rel.name };
}

export async function insertAutoDetectedRelationships(
  appDb: AppDb,
  foreignKeys: IntrospectedForeignKey[]
): Promise<number> {
  if (foreignKeys.length === 0) return 0;
  const now = new Date();
  let relationshipsAdded = 0;
  for (const fk of foreignKeys) {
    const relName = `${fk.fromModel}_${fk.fromColumn}_to_${fk.toModel}`;
    await appDb.db
      .insert(mdlRelationships)
      .values({
        id: relName,
        name: relName,
        fromModel: fk.fromModel,
        fromColumn: fk.fromColumn,
        toModel: fk.toModel,
        toColumn: fk.toColumn,
        cardinality: 'MANY_TO_ONE',
        description: `Auto-detected foreign key (${fk.fromModel}.${fk.fromColumn} → ${fk.toModel}.${fk.toColumn})`,
        updatedAt: now,
      })
      .onConflictDoNothing();
    relationshipsAdded += 1;
  }
  if (relationshipsAdded > 0) {
    invalidateMdlRegistryCache();
  }
  return relationshipsAdded;
}

export async function syncMdlSchema(
  appDb: AppDb,
  introspectedTables: IntrospectedTable[],
  foreignKeys: IntrospectedForeignKey[] = []
): Promise<{
  summary: {
    addedModels: number;
    addedColumns: number;
    orphanedColumns: number;
    restoredColumns: number;
    relationshipsAdded: number;
  };
  models: MdlModelWithStatus[];
}> {
  const current = await listMdlModelsWithStatus(appDb);
  const merged = mergeIntrospectedSchema(current.models, introspectedTables);
  await saveModelsWithStatusToAppDb(appDb, merged.models);
  const relationshipsAdded = await insertAutoDetectedRelationships(appDb, foreignKeys);
  return {
    summary: {
      addedModels: merged.summary.modelsAdded,
      addedColumns: merged.summary.columnsAdded,
      orphanedColumns: merged.summary.columnsOrphaned,
      restoredColumns: merged.summary.columnsRestored,
      relationshipsAdded,
    },
    models: merged.models,
  };
}

export async function applyModelEnrichment(
  appDb: AppDb,
  model: MdlModelWithStatus,
  suggestion: {
    description?: string;
    columns?: Array<{ name: string; description?: string }>;
    metrics?: Array<{ name: string; expression: string; description?: string }>;
  }
): Promise<{ touched: boolean; metricsAdded: number }> {
  const now = new Date();
  let touched = false;
  let metricsAdded = 0;

  if ((!model.description || model.description.trim().length === 0) && suggestion.description?.trim()) {
    await appDb.db
      .update(mdlModels)
      .set({ description: suggestion.description.trim(), updatedAt: now })
      .where(eq(mdlModels.name, model.name));
    touched = true;
  }

  if (Array.isArray(suggestion.columns)) {
    const existingCols = new Map(model.columns.map((col) => [col.name.toLowerCase(), col]));
    for (const pc of suggestion.columns) {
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

  if ((!model.metrics || model.metrics.length === 0) && Array.isArray(suggestion.metrics)) {
    for (const pm of suggestion.metrics) {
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

  if (touched) {
    invalidateMdlRegistryCache();
  }
  return { touched, metricsAdded };
}
