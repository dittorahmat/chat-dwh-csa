import { useMemo, useState } from "react";
import { formatIndonesianValue, type ValueFormat } from "../utils/formatters";

interface DataTableWidgetProps {
  columns: string[];
  rows: Record<string, unknown>[];
  pageSize?: number;
}

type SortDirection = "asc" | "desc" | null;

const CURRENCY_COL_RE =
  /revenue|sales|amount|nilai|rp|omzet|total_harga|price|cost|profit|margin(?!_pct)|budget|target/i;
const PERCENT_COL_RE = /pct|percent|persen|rate|ratio|growth|share|margin_pct/i;

function formatCellValue(col: string, value: unknown): { text: string; isNumeric: boolean } {
  if (value === null || value === undefined || value === "") {
    return { text: "—", isNumeric: false };
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const format: ValueFormat | undefined = PERCENT_COL_RE.test(col)
      ? "percent"
      : CURRENCY_COL_RE.test(col)
        ? "currency"
        : undefined;
    return { text: formatIndonesianValue(value, format), isNumeric: true };
  }

  return { text: String(value), isNumeric: false };
}

export function DataTableWidget({
  columns,
  rows,
  pageSize = 10,
}: DataTableWidgetProps) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>(null);
  const [page, setPage] = useState(1);

  const handleSort = (col: string) => {
    setPage(1);
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortCol(null);
      setSortDir(null);
    }
  };

  const sortedRows = useMemo(() => {
    if (!sortCol || !sortDir) return rows;
    return [...rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;

      if (typeof av === "number" && typeof bv === "number") {
        return sortDir === "asc" ? av - bv : bv - av;
      }

      const cmp = String(av).localeCompare(String(bv), "id-ID", { numeric: true });
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = sortedRows.slice(startIdx, startIdx + pageSize);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {columns.map((col) => {
                const isSorted = sortCol === col;
                return (
                  <th
                    key={col}
                    className="border-b border-slate-200 px-3 py-2.5 font-semibold whitespace-nowrap select-none"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(col)}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      <span>{col}</span>
                      <span className="text-[10px] text-slate-400">
                        {isSorted && sortDir === "asc"
                          ? "▲"
                          : isSorted && sortDir === "desc"
                            ? "▼"
                            : "⇅"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {pageRows.map((row, idx) => (
              <tr key={startIdx + idx} className="hover:bg-slate-50/70">
                {columns.map((col) => {
                  const { text, isNumeric } = formatCellValue(col, row[col]);
                  return (
                    <td
                      key={col}
                      className={`px-3 py-2 whitespace-nowrap text-slate-700 ${
                        isNumeric ? "text-right tabular-nums" : ""
                      }`}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600">
          <span>
            Menampilkan {startIdx + 1}–{Math.min(startIdx + pageSize, sortedRows.length)} dari{" "}
            {sortedRows.length} baris
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Prev
            </button>
            <span className="px-1.5 tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
