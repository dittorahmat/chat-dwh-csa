export interface SQLValidationResult {
  valid: boolean;
  sql?: string;
  error?: string;
}

const FORBIDDEN_KEYWORDS = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE)\b/i;

function stripCodeFences(raw: string): string {
  return raw
    .replace(/^```(?:sql)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

/**
 * Validates that a generated SQL query is a single read-only SELECT statement
 * and enforces a LIMIT clause (defaulting to LIMIT 100 if omitted).
 */
export function validateSQL(rawSql: string): SQLValidationResult {
  const cleaned = stripCodeFences(rawSql).replace(/;+$/, "").trim();

  if (!cleaned) {
    return { valid: false, error: "SQL query is empty." };
  }

  if (cleaned.includes(";")) {
    return { valid: false, error: "Query rejected: multiple statements are not allowed." };
  }

  if (!/^\s*SELECT\b/i.test(cleaned)) {
    return { valid: false, error: "Query rejected: only SELECT statements are allowed." };
  }

  if (FORBIDDEN_KEYWORDS.test(cleaned)) {
    return { valid: false, error: "Query rejected: contains forbidden write or DDL keyword." };
  }

  const hasLimit = /\bLIMIT\s+\d+\b/i.test(cleaned);
  const normalizedSql = hasLimit ? cleaned : `${cleaned} LIMIT 100`;

  return { valid: true, sql: normalizedSql };
}
