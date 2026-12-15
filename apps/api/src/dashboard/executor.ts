import type { DwhClient } from "../app";
import type { MdlRegistry } from "../semantic/mdl";
import { validateSQL } from "../sql/validator";
import { injectSlicerFilters } from "./slicer";
import type { SlicerState, WidgetSpec } from "./types";

/**
 * Validates and executes a single widget's SQL query against the DWH client,
 * optionally injecting SlicerState WHERE predicates.
 * Table widgets default to LIMIT 500; KPI and chart widgets default to LIMIT 100.
 */
export async function executeWidgetQuery(
  widget: WidgetSpec,
  db: DwhClient,
  mdlRegistry: MdlRegistry,
  slicer?: SlicerState
): Promise<WidgetSpec> {
  const defaultLimit = widget.type === "table" ? 500 : 100;
  const candidateSql = slicer ? injectSlicerFilters(widget.sql, slicer) : widget.sql;
  const validation = validateSQL(candidateSql, mdlRegistry, { defaultLimit });

  if (!validation.valid || !validation.sql) {
    return {
      ...widget,
      rows: undefined,
      columns: undefined,
      error: validation.error ?? "Generated SQL is not allowed",
    };
  }

  const finalSql = validation.sql;
  const preservedSql = slicer ? widget.sql : finalSql;

  try {
    const result = await db.executeQuery(finalSql);
    return {
      ...widget,
      sql: preservedSql,
      rows: result.rows,
      columns: result.columns,
      error: undefined,
    };
  } catch (err) {
    return {
      ...widget,
      sql: preservedSql,
      rows: undefined,
      columns: undefined,
      error: err instanceof Error ? err.message : "Query execution failed",
    };
  }
}

/**
 * Validates and executes all widgets in a DashboardSpec in parallel.
 */
export async function executeDashboardWidgets(
  widgets: WidgetSpec[],
  db: DwhClient,
  mdlRegistry: MdlRegistry,
  slicer?: SlicerState
): Promise<WidgetSpec[]> {
  return Promise.all(
    widgets.map((widget) => executeWidgetQuery(widget, db, mdlRegistry, slicer))
  );
}
