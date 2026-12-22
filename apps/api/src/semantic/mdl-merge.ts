import type { MdlColumn, MdlModel } from './mdl';

export interface IntrospectedColumn {
  name: string;
  type: string;
  primaryKey?: boolean;
}

export interface IntrospectedTable {
  name: string;
  columns: IntrospectedColumn[];
}

export interface MdlColumnWithStatus extends MdlColumn {
  orphaned?: boolean;
}

export interface MdlModelWithStatus extends Omit<MdlModel, 'columns'> {
  columns: MdlColumnWithStatus[];
}

export interface SchemaMergeSummary {
  modelsAdded: number;
  columnsAdded: number;
  columnsOrphaned: number;
  columnsRestored: number;
}

export function mergeIntrospectedSchema(
  existingModels: MdlModelWithStatus[],
  introspectedTables: IntrospectedTable[]
): { models: MdlModelWithStatus[]; summary: SchemaMergeSummary } {
  const existingByTable = new Map<string, MdlModelWithStatus>();
  for (const model of existingModels) {
    existingByTable.set(model.table.toLowerCase(), model);
  }

  const summary: SchemaMergeSummary = {
    modelsAdded: 0,
    columnsAdded: 0,
    columnsOrphaned: 0,
    columnsRestored: 0,
  };

  const mergedModels: MdlModelWithStatus[] = [];
  const seenTables = new Set<string>();

  for (const liveTable of introspectedTables) {
    const key = liveTable.name.toLowerCase();
    seenTables.add(key);

    const existing = existingByTable.get(key);
    if (!existing) {
      summary.modelsAdded += 1;
      summary.columnsAdded += liveTable.columns.length;
      mergedModels.push({
        name: liveTable.name,
        table: liveTable.name,
        description: undefined,
        columns: liveTable.columns.map((col) => ({
          name: col.name,
          type: col.type,
          exposed: true,
          primaryKey: Boolean(col.primaryKey),
          orphaned: false,
        })),
        metrics: [],
      });
      continue;
    }

    const liveColByName = new Map<string, IntrospectedColumn>();
    for (const col of liveTable.columns) {
      liveColByName.set(col.name.toLowerCase(), col);
    }

    const nextColumns: MdlColumnWithStatus[] = [];
    const seenCols = new Set<string>();

    for (const col of existing.columns) {
      const colKey = col.name.toLowerCase();
      seenCols.add(colKey);
      const liveCol = liveColByName.get(colKey);

      if (liveCol) {
        if (col.orphaned) {
          summary.columnsRestored += 1;
        }
        nextColumns.push({
          ...col,
          type: liveCol.type,
          primaryKey: liveCol.primaryKey ?? col.primaryKey,
          orphaned: false,
        });
      } else {
        if (!col.orphaned) {
          summary.columnsOrphaned += 1;
        }
        nextColumns.push({
          ...col,
          orphaned: true,
        });
      }
    }

    for (const liveCol of liveTable.columns) {
      const colKey = liveCol.name.toLowerCase();
      if (!seenCols.has(colKey)) {
        summary.columnsAdded += 1;
        nextColumns.push({
          name: liveCol.name,
          type: liveCol.type,
          exposed: true,
          primaryKey: Boolean(liveCol.primaryKey),
          orphaned: false,
        });
      }
    }

    mergedModels.push({
      ...existing,
      columns: nextColumns,
    });
  }

  for (const existing of existingModels) {
    if (!seenTables.has(existing.table.toLowerCase())) {
      const nextColumns = existing.columns.map((col) => {
        if (!col.orphaned) {
          summary.columnsOrphaned += 1;
        }
        return { ...col, orphaned: true };
      });
      mergedModels.push({
        ...existing,
        columns: nextColumns,
      });
    }
  }

  return { models: mergedModels, summary };
}
