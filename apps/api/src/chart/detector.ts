export type ChartType =
  | "bar"
  | "horizontal_bar"
  | "stacked_bar"
  | "line"
  | "area"
  | "pie"
  | "kpi"
  | "combo";

export interface ChartRecommendation {
  type: ChartType;
  xKey: string;
  yKey: string;
  yKeys?: string[];
  title?: string;
}

const DATE_LIKE_PATTERN = /^(bulan|tanggal|periode|date|month|tahun|year|minggu|week|tgl)$/i;
const PIE_KEYWORD_PATTERN = /\b(pie|donat|donut|proporsi|persentase)\b/i;
const STACKED_KEYWORD_PATTERN = /\b(stacked|tumpuk|komposisi|aging)\b/i;
const COMBO_KEYWORD_PATTERN = /\b(combo|gabungan|vs|bandingkan)\b/i;
const AREA_KEYWORD_PATTERN = /\b(area|arsir|kumulatif)\b/i;
const HORIZONTAL_KEYWORD_PATTERN = /\b(horizontal|top|peringkat|ranking)\b/i;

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

function averageLabelLength(xKey: string, rows: Record<string, unknown>[]): number {
  if (rows.length === 0) return 0;
  let total = 0;
  for (const row of rows) {
    total += String(row[xKey] ?? "").length;
  }
  return total / rows.length;
}

/**
 * Recommends a chart type (kpi, stacked_bar, combo, area, horizontal_bar, pie, line, or bar)
 * based on query result shape and optional user question.
 */
export function detectChart(
  columns: string[],
  rows: Record<string, unknown>[],
  question?: string
): ChartRecommendation | null {
  if (rows.length === 0 || columns.length === 0) {
    return null;
  }

  const numericCols = columns.filter((col) => isNumericColumn(col, rows));
  if (numericCols.length === 0) {
    return null;
  }

  if (rows.length === 1) {
    const xKey = columns[0];
    const yKey = numericCols[0];
    return {
      type: "kpi",
      xKey,
      yKey,
      title: xKey === yKey ? yKey : `${yKey} by ${xKey}`,
    };
  }

  if (rows.length < 2 || columns.length < 2) {
    return null;
  }

  const nonNumericCols = columns.filter((col) => !numericCols.includes(col));
  const xKey = nonNumericCols[0] ?? columns[0];
  const yKey = numericCols.find((col) => col !== xKey) ?? numericCols[0];

  if (!xKey || !yKey || xKey === yKey) {
    return null;
  }

  const multiNumericCols = numericCols.filter((col) => col !== xKey);
  const title = `${yKey} by ${xKey}`;

  if (multiNumericCols.length >= 2 && question && STACKED_KEYWORD_PATTERN.test(question)) {
    return {
      type: "stacked_bar",
      xKey,
      yKey,
      yKeys: multiNumericCols,
      title,
    };
  }

  if (multiNumericCols.length >= 2 && question && COMBO_KEYWORD_PATTERN.test(question)) {
    return {
      type: "combo",
      xKey,
      yKey,
      yKeys: multiNumericCols.slice(0, 2),
      title,
    };
  }

  if (question && PIE_KEYWORD_PATTERN.test(question)) {
    return { type: "pie", xKey, yKey, title };
  }

  if (question && AREA_KEYWORD_PATTERN.test(question)) {
    return { type: "area", xKey, yKey, title };
  }

  if (
    (question && HORIZONTAL_KEYWORD_PATTERN.test(question)) ||
    averageLabelLength(xKey, rows) > 14
  ) {
    return { type: "horizontal_bar", xKey, yKey, title };
  }

  const type: ChartType = looksLikeDateColumn(xKey) ? "line" : "bar";

  return {
    type,
    xKey,
    yKey,
    title,
  };
}
