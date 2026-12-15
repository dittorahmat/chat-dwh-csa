import type { DashboardSpec, SlicerState, WidgetSpec } from "../types/dashboard";
import { ChartWidget, type ChartConfig } from "./ChartWidget";
import { DataTableWidget } from "./DataTableWidget";
import { KpiCardWidget } from "./KpiCardWidget";
import { SlicerBar } from "./SlicerBar";

interface DashboardCanvasProps {
  dashboard: DashboardSpec;
  savedDashboardId: string | null;
  isRefreshing: boolean;
  isSaving: boolean;
  onApplySlicer: (next: SlicerState) => void;
  onRefresh: () => void;
  onSave: () => void;
  onClose: () => void;
}

function toChartConfig(widget: WidgetSpec): ChartConfig {
  const cols = widget.columns ?? [];
  const xKey = widget.xKey ?? cols[0] ?? "label";
  const yKey = widget.yKeys?.[0] ?? widget.valueKey ?? cols[1] ?? cols[0] ?? "value";
  return {
    type: widget.type === "kpi" ? "kpi" : (widget.chartType ?? "bar"),
    xKey,
    yKey,
    yKeys: widget.yKeys,
    title: widget.title,
    format: widget.format,
  };
}

export function DashboardCanvas({
  dashboard,
  savedDashboardId,
  isRefreshing,
  isSaving,
  onApplySlicer,
  onRefresh,
  onSave,
  onClose,
}: DashboardCanvasProps) {
  const kpiWidgets = dashboard.widgets.filter((w) => w.type === "kpi");
  const bodyWidgets = dashboard.widgets.filter((w) => w.type !== "kpi");

  return (
    <section
      className="flex h-full flex-col bg-slate-50/50"
      aria-label="Dashboard Canvas"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {dashboard.title}
            </h2>
            {savedDashboardId && (
              <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                Tersimpan
              </span>
            )}
          </div>
          {dashboard.summary && (
            <p className="mt-0.5 truncate text-xs text-slate-500">{dashboard.summary}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            title="Refresh data dashboard"
          >
            <svg
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            Refresh
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
            {isSaving ? "Menyimpan..." : savedDashboardId ? "Update" : "Pin Dashboard"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
            title="Tutup dashboard"
            aria-label="Tutup dashboard"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Global Slicer */}
      <SlicerBar
        slicer={dashboard.slicer ?? {}}
        onApply={onApplySlicer}
        isRefreshing={isRefreshing}
      />

      {/* Widgets Grid */}
      <div className="relative flex-1 overflow-y-auto p-4 sm:p-5">
        {isRefreshing && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-1 overflow-hidden bg-blue-100">
            <div className="h-full w-1/3 animate-pulse bg-blue-600" />
          </div>
        )}

        <div className="space-y-4">
          {kpiWidgets.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {kpiWidgets.map((widget) => {
                const rows = widget.rows ?? [];
                if (widget.error) {
                  return (
                    <div
                      key={widget.id}
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
                    >
                      <div className="font-semibold">{widget.title}</div>
                      <div className="mt-1">{widget.error}</div>
                    </div>
                  );
                }
                return (
                  <KpiCardWidget
                    key={widget.id}
                    chart={toChartConfig(widget)}
                    rows={rows}
                  />
                );
              })}
            </div>
          )}

          {bodyWidgets.length > 0 && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {bodyWidgets.map((widget) => {
                const isFullWidth = widget.span === 2 || widget.type === "table";
                const rows = widget.rows ?? [];
                const columns =
                  widget.columns && widget.columns.length > 0
                    ? widget.columns
                    : rows[0]
                      ? Object.keys(rows[0])
                      : [];

                return (
                  <div
                    key={widget.id}
                    className={`rounded-xl border border-slate-200 bg-white p-4 shadow-xs ${
                      isFullWidth ? "xl:col-span-2" : ""
                    }`}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {widget.title}
                      </h3>
                      <span className="text-[11px] text-slate-400">
                        {rows.length} baris
                      </span>
                    </div>

                    {widget.error ? (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                        {widget.error}
                      </div>
                    ) : rows.length === 0 ? (
                      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400">
                        Tidak ada data untuk filter saat ini
                      </div>
                    ) : widget.type === "table" ? (
                      <DataTableWidget columns={columns} rows={rows} />
                    ) : (
                      <ChartWidget
                        chart={{ ...toChartConfig(widget), title: undefined }}
                        rows={rows}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
