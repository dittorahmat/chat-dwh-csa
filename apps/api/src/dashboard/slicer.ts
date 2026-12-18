import type { SlicerState } from "./types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function escapeSqlString(value: string): string {
  return value.replace(/'/g, "''");
}

const SQL_CLAUSE_KEYWORDS = new Set([
  "ON",
  "WHERE",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "CROSS",
  "GROUP",
  "ORDER",
  "HAVING",
  "LIMIT",
  "UNION",
]);

function hasTableAlias(sql: string, tableName: string): boolean {
  const re = new RegExp(`\\b${tableName}\\s+(?:AS\\s+)?([a-z_][a-z0-9_]*)\\b`, "i");
  const match = re.exec(sql);
  if (!match) return false;
  return !SQL_CLAUSE_KEYWORDS.has(match[1].toUpperCase());
}

function buildDimensionCondition(
  sql: string,
  tableName: string,
  idColumn: string,
  columnName: string,
  fkColumn: string,
  escapedValue: string
): string | null {
  if (new RegExp(`\\b${tableName}\\b`, "i").test(sql)) {
    const colRef = hasTableAlias(sql, tableName) ? columnName : `${tableName}.${columnName}`;
    return `${colRef} = '${escapedValue}'`;
  }
  if (
    tableName === "dim_divisi" &&
    !/\b(?:fact_penjualan|fact_sales_targets|dim_sku|dim_salesman)\b/i.test(sql)
  ) {
    return null;
  }
  return `${fkColumn} IN (SELECT ${idColumn} FROM ${tableName} WHERE ${columnName} = '${escapedValue}')`;
}

/**
 * Builds safe SQL WHERE predicates from a SlicerState using actual DWH schema columns.
 * Date values are strictly validated as YYYY-MM-DD; string values are single-quote escaped.
 */
export function buildSlicerConditions(slicer?: SlicerState, sql = ""): string[] {
  if (!slicer) return [];
  const conditions: string[] = [];

  const dateCol = /\bfact_(?:inventory|aging_ar)\b/i.test(sql)
    ? "tanggal_snapshot"
    : /\bfact_purchasing\b/i.test(sql)
      ? "tanggal_po"
      : "tanggal";

  if (slicer.dateFrom && ISO_DATE_RE.test(slicer.dateFrom.trim())) {
    conditions.push(`${dateCol} >= '${slicer.dateFrom.trim()}'`);
  }
  if (slicer.dateTo && ISO_DATE_RE.test(slicer.dateTo.trim())) {
    conditions.push(`${dateCol} <= '${slicer.dateTo.trim()}'`);
  }
  if (slicer.cabang && slicer.cabang.trim().length > 0) {
    const cond = buildDimensionCondition(
      sql,
      "dim_cabang",
      "cabang_id",
      "nama_cabang",
      "cabang_id",
      escapeSqlString(slicer.cabang.trim())
    );
    if (cond) conditions.push(cond);
  }
  if (slicer.divisi && slicer.divisi.trim().length > 0) {
    const cond = buildDimensionCondition(
      sql,
      "dim_divisi",
      "divisi_id",
      "nama_divisi",
      "divisi_id",
      escapeSqlString(slicer.divisi.trim())
    );
    if (cond) conditions.push(cond);
  }

  return conditions;
}

/**
 * Safely injects SlicerState WHERE predicates into a validated read-only SELECT query.
 * Preserves existing WHERE, GROUP BY, HAVING, ORDER BY, and LIMIT clauses.
 */
export function injectSlicerFilters(sql: string, slicer?: SlicerState): string {
  const conditions = buildSlicerConditions(slicer, sql);
  if (conditions.length === 0) return sql;

  const predicate = conditions.join(" AND ");
  const whereMatch = /\bWHERE\b/i.exec(sql);

  if (whereMatch) {
    const insertPos = whereMatch.index + whereMatch[0].length;
    return `${sql.slice(0, insertPos)} (${predicate}) AND${sql.slice(insertPos)}`;
  }

  const trailingClauseMatch = /\b(GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT)\b/i.exec(sql);
  if (trailingClauseMatch) {
    const insertPos = trailingClauseMatch.index;
    return `${sql.slice(0, insertPos)}WHERE ${predicate} ${sql.slice(insertPos)}`;
  }

  return `${sql} WHERE ${predicate}`;
}
