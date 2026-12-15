export type ValueFormat = "currency" | "number" | "percent";

export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function formatIndonesianValue(value: number, format?: ValueFormat): string {
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(value);

  if (format === "currency") {
    return `Rp ${formatted}`;
  }
  if (format === "percent") {
    return `${formatted}%`;
  }
  return formatted;
}
