export type ChartType = "bar" | "line" | "pie";

export interface ChartRecommendation {
  type: ChartType;
  xKey: string;
  yKey: string;
  title?: string;
}

const DATE_LIKE_PATTERN = /^(bulan|tanggal|periode|date|month|tahun|year|minggu|week|tgl)$/i;
const PIE_KEYWORD_PATTERN = /\b(pie|donat|donut|proporsi|persentase)\b/i;

function isNumericValue(val: unknown): boolean {
  if (typeof val === "number") {
    return Number.isFinite(val);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return false;
    return Number.isFinite(Number(trimmed));
  }
  return false;
}

function isNumericColumn(col: string, rows: Record<string, unknown>[]): boolean {
  let hasNonNull = false;
  for (const row of rows) {
    const val = row[col];
    if (val === null || val === undefined) continue;
    hasNonNull = true;
    if (!isNumericValue(val)) return false;
  }
  return hasNonNull;
}

function looksLikeDateColumn(col: string): boolean {
  if (DATE_LIKE_PATTERN.test(col.trim())) return true;
  const lower = col.toLowerCase();
  return (
    lower.includes("bulan") ||
    lower.includes("tanggal") ||
    lower.includes("periode") ||
    lower.includes("date") ||
    lower.includes("month")
  );
}

/**
 * Recommends a bar, line, or pie chart when query results have at least 2 rows,
 * 2 columns, and a numeric Y column.
 */
export function detectChart(
  columns: string[],
  rows: Record<string, unknown>[],
  question?: string
): ChartRecommendation | null {
  if (rows.length < 2 || columns.length < 2) {
    return null;
  }

  const numericCols = columns.filter((col) => isNumericColumn(col, rows));
  if (numericCols.length === 0) {
    return null;
  }

  const nonNumericCols = columns.filter((col) => !numericCols.includes(col));
  const xKey = nonNumericCols[0] ?? columns[0];
  const yKey = numericCols.find((col) => col !== xKey) ?? numericCols[0];

  if (!xKey || !yKey || xKey === yKey) {
    return null;
  }

  const type: ChartType =
    question && PIE_KEYWORD_PATTERN.test(question)
      ? "pie"
      : looksLikeDateColumn(xKey)
        ? "line"
        : "bar";

  return {
    type,
    xKey,
    yKey,
    title: `${yKey} by ${xKey}`,
  };
}
