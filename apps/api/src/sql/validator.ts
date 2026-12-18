import type { MdlRegistry } from "../semantic/mdl";

export type SQLRejectionReason =
  | "empty"
  | "multiple_statements"
  | "non_select"
  | "forbidden_keyword"
  | "unexposed_table"
  | "hidden_column";

export interface SQLValidationResult {
  valid: boolean;
  sql?: string;
  error?: string;
  reason?: SQLRejectionReason;
}

const FORBIDDEN_KEYWORDS = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE)\b/i;

function stripCodeFences(raw: string): string {
  return raw
    .replace(/^```(?:sql)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export interface SQLValidationOptions {
  defaultLimit?: number;
}

/**
 * Validates that a generated SQL query is a single read-only SELECT statement,
 * enforces a LIMIT clause (defaulting to LIMIT 100 if omitted), and optionally
 * enforces MDL selective-exposure guardrails.
 */
export function validateSQL(
  rawSql: string,
  mdlRegistry?: MdlRegistry,
  options?: SQLValidationOptions
): SQLValidationResult {
  const cleaned = stripCodeFences(rawSql).replace(/;+$/, "").trim();

  if (!cleaned) {
    return { valid: false, error: "SQL query is empty.", reason: "empty" };
  }

  if (cleaned.includes(";")) {
    return {
      valid: false,
      error: "Query rejected: multiple statements are not allowed.",
      reason: "multiple_statements",
    };
  }

  if (!/^\s*SELECT\b/i.test(cleaned)) {
    return {
      valid: false,
      error: "Query rejected: only SELECT statements are allowed.",
      reason: "non_select",
    };
  }

  if (FORBIDDEN_KEYWORDS.test(cleaned)) {
    return {
      valid: false,
      error: "Query rejected: contains forbidden write or DDL keyword.",
      reason: "forbidden_keyword",
    };
  }

  if (mdlRegistry) {
    // Strip simple EXTRACT(<field> FROM <col>) so its internal FROM keyword isn't mistaken for a table reference,
    // without stripping nested subqueries like EXTRACT(YEAR FROM (SELECT ... FROM users)).
    const sqlForTableScan = cleaned.replace(
      /\bEXTRACT\s*\(\s*[a-zA-Z_]+\s+FROM\s+[a-zA-Z_][a-zA-Z0-9_.]*\s*\)/gi,
      ""
    );
    const tableMatches = sqlForTableScan.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi);
    for (const match of tableMatches) {
      const tableName = match[1];
      if (!mdlRegistry.exposedColumnsByTable.has(tableName)) {
        return {
          valid: false,
          error: `Query rejected: table "${tableName}" is not exposed in the semantic model.`,
          reason: "unexposed_table",
        };
      }
    }

    for (const model of mdlRegistry.models.values()) {
      for (const col of model.columns) {
        if (col.exposed === false) {
          const colPattern = new RegExp(`\\b${col.name}\\b`, "i");
          if (colPattern.test(cleaned)) {
            return {
              valid: false,
              error: `Query rejected: column "${model.table}.${col.name}" is hidden by selective exposure.`,
              reason: "hidden_column",
            };
          }
        }
      }
    }
  }

  const defaultLimit = options?.defaultLimit ?? 100;
  const limitMatch = /\bLIMIT\s+(\d+)\b/i.exec(cleaned);
  const normalizedSql = limitMatch
    ? Number(limitMatch[1]) > defaultLimit
      ? cleaned.replace(/\bLIMIT\s+\d+\b/i, `LIMIT ${defaultLimit}`)
      : cleaned
    : `${cleaned} LIMIT ${defaultLimit}`;

  return { valid: true, sql: normalizedSql };
}
