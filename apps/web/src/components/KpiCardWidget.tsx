import type { ChartConfig } from "./ChartWidget";
import { formatIndonesianValue } from "../utils/formatters";

interface KpiCardWidgetProps {
  chart: ChartConfig;
  rows: Record<string, unknown>[];
}

export function KpiCardWidget({ chart, rows }: KpiCardWidgetProps) {
  const firstRow = rows[0];
  if (!firstRow) return null;

  const rawVal = Number(firstRow[chart.yKey] ?? 0);
  if (!Number.isFinite(rawVal)) return null;

  const subLabel =
    chart.xKey && chart.xKey !== chart.yKey
      ? `${String(firstRow[chart.xKey] ?? "")} · ${chart.yKey}`
      : chart.yKey;

  return (
    <div
      className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs"
      role="figure"
      aria-label={chart.title ?? "KPI"}
    >
      {chart.title && (
        <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          {chart.title}
        </div>
      )}
      <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
        {formatIndonesianValue(rawVal, chart.format)}
      </div>
      <div className="mt-1 text-xs text-slate-500">{subLabel}</div>
    </div>
  );
}
