import { useState } from "react";
import { exportChartImage, exportToExcel } from "../utils/export";

interface MessageExportBarProps {
  text: string;
  title?: string;
  hasChart: boolean;
  columns?: string[];
  rows?: Record<string, unknown>[];
  chartContainerRef: React.RefObject<HTMLDivElement | null>;
}

export function MessageExportBar({
  text,
  title,
  hasChart,
  columns,
  rows,
  chartContainerRef,
}: MessageExportBarProps) {
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState<"png" | "jpeg" | "xlsx" | null>(null);

  const hasTable = Boolean(columns && columns.length > 0 && rows && rows.length > 0);
  const exportTitle = title || "Analisis DWH CSAP";

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  }

  async function handleExportImage(format: "png" | "jpeg") {
    setExporting(format);
    try {
      await exportChartImage(chartContainerRef.current, exportTitle, format);
    } finally {
      setExporting(null);
    }
  }

  async function handleExportExcel() {
    if (!columns || !rows) return;
    setExporting("xlsx");
    try {
      await exportToExcel({
        title: exportTitle,
        summary: text,
        columns,
        rows,
        chartContainer: chartContainerRef.current,
      });
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <button
        type="button"
        onClick={() => void handleCopySummary()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98]"
      >
        {copied ? (
          <>
            <svg className="h-3.5 w-3.5 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-emerald-700">Tersalin</span>
          </>
        ) : (
          <>
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            <span>Salin Ringkasan</span>
          </>
        )}
      </button>

      {hasChart &&
        ([
          { format: "png", label: "PNG" },
          { format: "jpeg", label: "JPG" },
        ] as const).map(({ format, label }) => (
          <button
            key={format}
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExportImage(format)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] disabled:opacity-50"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="M21 15l-5-5L5 21" />
            </svg>
            <span>{exporting === format ? "Mengekspor..." : label}</span>
          </button>
        ))}

      {hasTable && (
        <button
          type="button"
          disabled={exporting !== null}
          onClick={() => void handleExportExcel()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-medium text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100/70 active:scale-[0.98] disabled:opacity-50"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8M8 17h8" />
          </svg>
          <span>{exporting === "xlsx" ? "Membuat Excel..." : "Excel (.xlsx)"}</span>
        </button>
      )}
    </div>
  );
}
