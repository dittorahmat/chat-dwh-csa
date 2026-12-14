import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

export type MdlCardinality =
  | 'ONE_TO_ONE'
  | 'ONE_TO_MANY'
  | 'MANY_TO_ONE'
  | 'MANY_TO_MANY';

const VALID_CARDINALITIES = new Set<string>([
  'ONE_TO_ONE',
  'ONE_TO_MANY',
  'MANY_TO_ONE',
  'MANY_TO_MANY',
]);

export interface MdlColumn {
  name: string;
  type: string;
  description?: string;
  exposed?: boolean;
  primaryKey?: boolean;
}

export interface MdlMetric {
  name: string;
  expression: string;
  description?: string;
}

export interface MdlModel {
  name: string;
  table: string;
  description?: string;
  columns: MdlColumn[];
  metrics?: MdlMetric[];
}

export interface MdlRelationshipEndpoint {
  model: string;
  column: string;
}

export interface MdlRelationship {
  name: string;
  from: MdlRelationshipEndpoint;
  to: MdlRelationshipEndpoint;
  cardinality: MdlCardinality;
  description?: string;
}

export interface MdlRegistry {
  models: Map<string, MdlModel>;
  relationships: MdlRelationship[];
  exposedColumnsByTable: Map<string, Set<string>>;
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`MDL validation error: "${field}" must be a non-empty string`);
  }
  return value.trim();
}

export function parseMdlModelsYaml(yamlText: string): MdlModel[] {
  const parsed = parseYaml(yamlText) as { models?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.models)) {
    throw new Error('MDL validation error: YAML must contain a top-level "models" array');
  }

  return parsed.models.map((rawModel, idx) => {
    if (!rawModel || typeof rawModel !== 'object') {
      throw new Error(`MDL validation error: models[${idx}] must be an object`);
    }
    const m = rawModel as Record<string, unknown>;
    const name = assertNonEmptyString(m.name, `models[${idx}].name`);
    const table = assertNonEmptyString(m.table ?? name, `models[${idx}].table`);
    const description = typeof m.description === 'string' ? m.description.trim() : undefined;

    if (!Array.isArray(m.columns) || m.columns.length === 0) {
      throw new Error(`MDL validation error: model "${name}" must have a non-empty "columns" array`);
    }

    const columns: MdlColumn[] = m.columns.map((rawCol, cIdx) => {
      if (!rawCol || typeof rawCol !== 'object') {
        throw new Error(`MDL validation error: ${name}.columns[${cIdx}] must be an object`);
      }
      const c = rawCol as Record<string, unknown>;
      return {
        name: assertNonEmptyString(c.name, `${name}.columns[${cIdx}].name`),
        type: assertNonEmptyString(c.type, `${name}.columns[${cIdx}].type`),
        description: typeof c.description === 'string' ? c.description.trim() : undefined,
        exposed: c.exposed === undefined ? true : Boolean(c.exposed),
        primaryKey: c.primary_key === undefined ? Boolean(c.primaryKey) : Boolean(c.primary_key),
      };
    });

    const metrics: MdlMetric[] | undefined = Array.isArray(m.metrics)
      ? m.metrics.map((rawMetric, mIdx) => {
          if (!rawMetric || typeof rawMetric !== 'object') {
            throw new Error(`MDL validation error: ${name}.metrics[${mIdx}] must be an object`);
          }
          const mt = rawMetric as Record<string, unknown>;
          return {
            name: assertNonEmptyString(mt.name, `${name}.metrics[${mIdx}].name`),
            expression: assertNonEmptyString(mt.expression, `${name}.metrics[${mIdx}].expression`),
            description: typeof mt.description === 'string' ? mt.description.trim() : undefined,
          };
        })
      : undefined;

    return { name, table, description, columns, metrics };
  });
}

export function parseMdlRelationshipsYaml(yamlText: string): MdlRelationship[] {
  const parsed = parseYaml(yamlText) as { relationships?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.relationships)) {
    throw new Error('MDL validation error: YAML must contain a top-level "relationships" array');
  }

  return parsed.relationships.map((rawRel, idx) => {
    if (!rawRel || typeof rawRel !== 'object') {
      throw new Error(`MDL validation error: relationships[${idx}] must be an object`);
    }
    const r = rawRel as Record<string, unknown>;
    const name = assertNonEmptyString(r.name, `relationships[${idx}].name`);
    const cardinality = assertNonEmptyString(r.cardinality, `relationships[${idx}].cardinality`);
    if (!VALID_CARDINALITIES.has(cardinality)) {
      throw new Error(
        `MDL validation error: relationship "${name}" has invalid cardinality "${cardinality}"`
      );
    }

    const fromRaw = r.from as Record<string, unknown> | undefined;
    const toRaw = r.to as Record<string, unknown> | undefined;
    if (!fromRaw || typeof fromRaw !== 'object' || !toRaw || typeof toRaw !== 'object') {
      throw new Error(`MDL validation error: relationship "${name}" must have "from" and "to" objects`);
    }

    return {
      name,
      from: {
        model: assertNonEmptyString(fromRaw.model, `relationships[${idx}].from.model`),
        column: assertNonEmptyString(fromRaw.column, `relationships[${idx}].from.column`),
      },
      to: {
        model: assertNonEmptyString(toRaw.model, `relationships[${idx}].to.model`),
        column: assertNonEmptyString(toRaw.column, `relationships[${idx}].to.column`),
      },
      cardinality: cardinality as MdlCardinality,
      description: typeof r.description === 'string' ? r.description.trim() : undefined,
    };
  });
}

function validateEndpoint(
  relName: string,
  side: 'from' | 'to',
  endpoint: MdlRelationshipEndpoint,
  modelMap: Map<string, MdlModel>
): void {
  const model = modelMap.get(endpoint.model);
  if (!model) {
    throw new Error(
      `MDL validation error: relationship "${relName}" references unknown ${side}.model "${endpoint.model}"`
    );
  }
  if (!model.columns.some((c) => c.name === endpoint.column)) {
    throw new Error(
      `MDL validation error: relationship "${relName}" references unknown column "${endpoint.model}.${endpoint.column}"`
    );
  }
}

export function validateMdlRegistry(
  models: MdlModel[],
  relationships: MdlRelationship[]
): MdlRegistry {
  const modelMap = new Map<string, MdlModel>();
  const exposedColumnsByTable = new Map<string, Set<string>>();

  for (const model of models) {
    if (modelMap.has(model.name)) {
      throw new Error(`MDL validation error: duplicate model "${model.name}"`);
    }
    const seenCols = new Set<string>();
    const exposedCols = new Set<string>();
    for (const col of model.columns) {
      if (seenCols.has(col.name)) {
        throw new Error(`MDL validation error: duplicate column "${col.name}" in model "${model.name}"`);
      }
      seenCols.add(col.name);
      if (col.exposed !== false) {
        exposedCols.add(col.name);
      }
    }
    modelMap.set(model.name, model);
    exposedColumnsByTable.set(model.table, exposedCols);
  }

  const seenRels = new Set<string>();
  for (const rel of relationships) {
    if (seenRels.has(rel.name)) {
      throw new Error(`MDL validation error: duplicate relationship "${rel.name}"`);
    }
    seenRels.add(rel.name);

    validateEndpoint(rel.name, 'from', rel.from, modelMap);
    validateEndpoint(rel.name, 'to', rel.to, modelMap);
  }

  return {
    models: modelMap,
    relationships,
    exposedColumnsByTable,
  };
}

export function loadMdlFromDir(semanticDir: string): MdlRegistry {
  const modelsDir = join(semanticDir, 'models');
  if (!existsSync(modelsDir)) {
    throw new Error(`MDL load error: models directory not found at ${modelsDir}`);
  }

  const modelFiles = readdirSync(modelsDir)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .sort();

  const allModels: MdlModel[] = [];
  for (const file of modelFiles) {
    const content = readFileSync(join(modelsDir, file), 'utf-8');
    allModels.push(...parseMdlModelsYaml(content));
  }

  const relPath = join(semanticDir, 'relationships.yml');
  const relationships = existsSync(relPath)
    ? parseMdlRelationshipsYaml(readFileSync(relPath, 'utf-8'))
    : [];

  return validateMdlRegistry(allModels, relationships);
}

export function loadMdlFromStrings(
  modelYamls: string[],
  relationshipsYaml?: string
): MdlRegistry {
  const allModels: MdlModel[] = [];
  for (const content of modelYamls) {
    allModels.push(...parseMdlModelsYaml(content));
  }
  const relationships = relationshipsYaml
    ? parseMdlRelationshipsYaml(relationshipsYaml)
    : [];
  return validateMdlRegistry(allModels, relationships);
}
