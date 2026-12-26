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

interface DateColumnRule {
  pattern: RegExp;
  column: string;
}

interface DimensionSlicerRule {
  key: "cabang" | "divisi";
  tableName: string;
  idColumn: string;
  columnName: string;
  fkColumn: string;
  applicableTables?: RegExp;
}

const DATE_COLUMN_RULES: DateColumnRule[] = [
  { pattern: /\bfact_(?:inventory|aging_ar)\b/i, column: "tanggal_snapshot" },
  { pattern: /\bfact_purchasing\b/i, column: "tanggal_po" },
];

const DEFAULT_DATE_COLUMN = "tanggal";

const DIMENSION_SLICER_RULES: DimensionSlicerRule[] = [
  {
    key: "cabang",
    tableName: "dim_cabang",
    idColumn: "cabang_id",
    columnName: "nama_cabang",
    fkColumn: "cabang_id",
  },
  {
    key: "divisi",
    tableName: "dim_divisi",
    idColumn: "divisi_id",
    columnName: "nama_divisi",
    fkColumn: "divisi_id",
    applicableTables: /\b(?:fact_penjualan|fact_sales_targets|dim_sku|dim_salesman)\b/i,
  },
];

function resolveDateColumn(sql: string): string {
  for (const rule of DATE_COLUMN_RULES) {
    if (rule.pattern.test(sql)) return rule.column;
  }
  return DEFAULT_DATE_COLUMN;
}

function buildDimensionCondition(
  sql: string,
  rule: DimensionSlicerRule,
  escapedValue: string
): string | null {
  if (new RegExp(`\\b${rule.tableName}\\b`, "i").test(sql)) {
    const colRef = hasTableAlias(sql, rule.tableName)
      ? rule.columnName
      : `${rule.tableName}.${rule.columnName}`;
    return `${colRef} = '${escapedValue}'`;
  }
  if (rule.applicableTables && !rule.applicableTables.test(sql)) {
    return null;
  }
  return `${rule.fkColumn} IN (SELECT ${rule.idColumn} FROM ${rule.tableName} WHERE ${rule.columnName} = '${escapedValue}')`;
}

/**
 * Builds safe SQL WHERE predicates from a SlicerState using declarative DWH schema rules.
 * Date values are strictly validated as YYYY-MM-DD; string values are single-quote escaped.
 */
export function buildSlicerConditions(slicer?: SlicerState, sql = ""): string[] {
  if (!slicer) return [];
  const conditions: string[] = [];
  const dateCol = resolveDateColumn(sql);

  if (slicer.dateFrom && ISO_DATE_RE.test(slicer.dateFrom.trim())) {
    conditions.push(`${dateCol} >= '${slicer.dateFrom.trim()}'`);
  }
  if (slicer.dateTo && ISO_DATE_RE.test(slicer.dateTo.trim())) {
    conditions.push(`${dateCol} <= '${slicer.dateTo.trim()}'`);
  }

  for (const rule of DIMENSION_SLICER_RULES) {
    const rawValue = slicer[rule.key]?.trim();
    if (!rawValue) continue;
    const cond = buildDimensionCondition(sql, rule, escapeSqlString(rawValue));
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
