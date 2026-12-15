import { useCallback, useEffect, useState } from "react";

export type InsightSeverity = "high" | "medium" | "low";
export type InsightCategory = "retur" | "inventory" | "aging_ar" | "omzet";

export interface ProactiveInsight {
  id: string;
  category: InsightCategory;
  severity: InsightSeverity;
  title: string;
  metric: string;
  summary: string;
  suggestedPrompt: string;
}

interface ProactiveInsightsProps {
  disabled?: boolean;
  onSelectPrompt: (prompt: string) => void;
}

const CATEGORY_LABELS: Record<InsightCategory, string> = {
  retur: "Retur",
  inventory: "Stok & Dead Stock",
  aging_ar: "Aging AR",
  omzet: "Omzet & Margin",
};

const SEVERITY_STYLES: Record<InsightSeverity, { badge: string; dot: string; label: string }> = {
  high: {
    badge: "border-rose-200 bg-rose-50 text-rose-700",
    dot: "bg-rose-500",
    label: "Kritis",
  },
  medium: {
    badge: "border-amber-200 bg-amber-50 text-amber-700",
    dot: "bg-amber-500",
    label: "Perhatian",
  },
  low: {
    badge: "border-slate-200 bg-slate-50 text-slate-600",
    dot: "bg-slate-400",
    label: "Info",
  },
};

export function ProactiveInsights({ disabled, onSelectPrompt }: ProactiveInsightsProps) {
  const [insights, setInsights] = useState<ProactiveInsight[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchInsights = useCallback(async (refresh = false, isCancelled?: () => boolean) => {
    if (refresh) {
      setRefreshing(true);
    }
    try {
      const url = refresh ? "/api/insights/proactive?refresh=true" : "/api/insights/proactive";
      const res = await fetch(url, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as
        | ProactiveInsight[]
        | { insights?: ProactiveInsight[]; generatedAt?: string };
      const items = Array.isArray(data) ? data : data.insights ?? [];
      const nextGeneratedAt = Array.isArray(data) ? null : data.generatedAt ?? null;
      if (!isCancelled?.()) {
        setInsights(items.slice(0, 5));
        setGeneratedAt(nextGeneratedAt);
      }
    } catch {
      // Silently degrade if proactive insights endpoint is unavailable
    } finally {
      if (!isCancelled?.()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchInsights(false, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchInsights]);

  if (loading) {
    return (
      <div className="mt-7 w-full max-w-2xl">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
          Memindai Anomali DWH...
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-50/70"
            />
          ))}
        </div>
      </div>
    );
  }

  if (insights.length === 0) {
    return null;
  }

  return (
    <section className="mt-7 w-full max-w-2xl" aria-label="Anomali dan Insight Proaktif">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Anomali &amp; Insight Proaktif
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            Klik untuk analisis penyebab
          </span>
          <button
            type="button"
            disabled={disabled || refreshing}
            onClick={() => void fetchInsights(true)}
            title={
              generatedAt
                ? `Terakhir diperbarui: ${new Date(generatedAt).toLocaleString("id-ID")}`
                : "Perbarui insight proaktif"
            }
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          >
            <svg
              className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>{refreshing ? "Memperbarui..." : "Perbarui"}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {insights.map((item) => {
          const sev = SEVERITY_STYLES[item.severity] ?? SEVERITY_STYLES.medium;
          const catLabel = CATEGORY_LABELS[item.category] ?? item.category;

          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectPrompt(item.suggestedPrompt)}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300 hover:bg-slate-50/80 active:scale-[0.99] disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${sev.badge}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${sev.dot}`} />
                    {catLabel}
                  </span>
                  <span className="text-xs font-semibold text-slate-900 tabular-nums">
                    {item.metric}
                  </span>
                </div>
                <div className="mt-2 text-xs font-semibold text-slate-900">
                  {item.title}
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                  {item.summary}
                </p>
              </div>
              <div className="mt-2.5 flex items-center gap-1 text-[11px] font-medium text-slate-500 transition group-hover:text-slate-900">
                <span>Analisis penyebab</span>
                <span aria-hidden="true">→</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
