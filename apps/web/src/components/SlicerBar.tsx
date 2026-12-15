import { FormEvent, useEffect, useState } from "react";
import type { SlicerState } from "../types/dashboard";

interface SlicerBarProps {
  slicer: SlicerState;
  onApply: (next: SlicerState) => void;
  isRefreshing: boolean;
}

const DIVISI_OPTIONS = ["", "Bahan Bangunan", "Kimia", "FMCG"];

export function SlicerBar({ slicer, onApply, isRefreshing }: SlicerBarProps) {
  const [dateFrom, setDateFrom] = useState(slicer.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(slicer.dateTo ?? "");
  const [cabang, setCabang] = useState(slicer.cabang ?? "");
  const [divisi, setDivisi] = useState(slicer.divisi ?? "");

  useEffect(() => {
    setDateFrom(slicer.dateFrom ?? "");
    setDateTo(slicer.dateTo ?? "");
    setCabang(slicer.cabang ?? "");
    setDivisi(slicer.divisi ?? "");
  }, [slicer.dateFrom, slicer.dateTo, slicer.cabang, slicer.divisi]);

  const hasActiveFilter = Boolean(
    dateFrom.trim() || dateTo.trim() || cabang.trim() || divisi.trim(),
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onApply({
      dateFrom: dateFrom.trim() || undefined,
      dateTo: dateTo.trim() || undefined,
      cabang: cabang.trim() || undefined,
      divisi: divisi.trim() || undefined,
    });
  }

  function handleReset() {
    setDateFrom("");
    setDateTo("");
    setCabang("");
    setDivisi("");
    onApply({});
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-end gap-2.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5"
      aria-label="Dashboard Slicer"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor="slicer-date-from" className="text-[11px] font-medium text-slate-500">
          Dari Tanggal
        </label>
        <input
          id="slicer-date-from"
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="slicer-date-to" className="text-[11px] font-medium text-slate-500">
          Sampai Tanggal
        </label>
        <input
          id="slicer-date-to"
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="slicer-cabang" className="text-[11px] font-medium text-slate-500">
          Cabang
        </label>
        <input
          id="slicer-cabang"
          type="text"
          value={cabang}
          onChange={(e) => setCabang(e.target.value)}
          placeholder="Semua Cabang"
          className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="slicer-divisi" className="text-[11px] font-medium text-slate-500">
          Divisi
        </label>
        <select
          id="slicer-divisi"
          value={divisi}
          onChange={(e) => setDivisi(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
        >
          {DIVISI_OPTIONS.map((opt) => (
            <option key={opt || "all"} value={opt}>
              {opt || "Semua Divisi"}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="submit"
          disabled={isRefreshing}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
        >
          {isRefreshing ? "Memuat..." : "Terapkan"}
        </button>
        {hasActiveFilter && (
          <button
            type="button"
            onClick={handleReset}
            disabled={isRefreshing}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
          >
            Reset
          </button>
        )}
      </div>
    </form>
  );
}
