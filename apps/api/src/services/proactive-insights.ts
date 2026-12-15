import type { DwhClient } from "../app";
import type { LLMProvider } from "../llm/provider";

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

export interface ProactiveInsightsOptions {
  llm?: LLMProvider;
  forceRefresh?: boolean;
}

export interface ProactiveInsightsResult {
  insights: ProactiveInsight[];
  generatedAt: string;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

let cachedResult: ProactiveInsightsResult | null = null;
let cachedAt = 0;

export function clearProactiveInsightsCache(): void {
  cachedResult = null;
  cachedAt = 0;
}

const SQL_LONJAKAN_RETUR = `
WITH max_dt AS (
  SELECT MAX(tanggal) AS dt FROM fact_penjualan
),
period_retur AS (
  SELECT
    c.nama_cabang,
    SUM(CASE WHEN fp.tanggal > m.dt - INTERVAL '30 days' THEN fp.retur_penjualan ELSE 0 END) AS curr_retur,
    SUM(CASE WHEN fp.tanggal <= m.dt - INTERVAL '30 days' AND fp.tanggal > m.dt - INTERVAL '60 days' THEN fp.retur_penjualan ELSE 0 END) AS prev_retur
  FROM fact_penjualan fp
  JOIN dim_cabang c ON c.cabang_id = fp.cabang_id
  CROSS JOIN max_dt m
  WHERE m.dt IS NOT NULL AND fp.tanggal > m.dt - INTERVAL '60 days'
  GROUP BY c.nama_cabang
)
SELECT
  nama_cabang,
  curr_retur,
  prev_retur,
  ROUND(((curr_retur - prev_retur) / NULLIF(prev_retur, 0)) * 100, 1) AS growth_pct
FROM period_retur
WHERE prev_retur > 0
  AND ((curr_retur - prev_retur) / prev_retur) > 0.20
ORDER BY growth_pct DESC
LIMIT 1;
`.trim();

const SQL_STOK_KRITIS_DEAD_STOCK = `
WITH max_inv AS (
  SELECT MAX(tanggal_snapshot) AS dt FROM fact_inventory
),
max_sale AS (
  SELECT MAX(tanggal) AS dt FROM fact_penjualan
),
sales_stats AS (
  SELECT
    fp.cabang_id,
    fp.sku_id,
    SUM(CASE WHEN fp.tanggal > ms.dt - INTERVAL '30 days' THEN fp.qty_terjual ELSE 0 END) / 30.0 AS avg_daily_qty,
    MAX(fp.tanggal) AS last_sale_date
  FROM fact_penjualan fp
  CROSS JOIN max_sale ms
  WHERE ms.dt IS NOT NULL
  GROUP BY fp.cabang_id, fp.sku_id
)
SELECT
  COUNT(*) FILTER (WHERE COALESCE(ss.avg_daily_qty, 0) > 0 AND (fi.stok_tersedia / ss.avg_daily_qty) < 7) AS stok_kritis_count,
  COUNT(*) FILTER (WHERE fi.stok_tersedia > 0 AND (ss.last_sale_date IS NULL OR ss.last_sale_date < ms.dt - INTERVAL '90 days')) AS dead_stock_count
FROM fact_inventory fi
CROSS JOIN max_inv mi
CROSS JOIN max_sale ms
LEFT JOIN sales_stats ss ON ss.cabang_id = fi.cabang_id AND ss.sku_id = fi.sku_id
WHERE mi.dt IS NOT NULL AND fi.tanggal_snapshot = mi.dt;
`.trim();

const SQL_AGING_AR = `
WITH max_ar AS (
  SELECT MAX(tanggal_snapshot) AS dt FROM fact_aging_ar
),
cabang_ar AS (
  SELECT
    c.nama_cabang,
    SUM(fa.aging_61_90 + fa.aging_gt_90) AS overdue_ar,
    SUM(fa.total_piutang) AS total_ar
  FROM fact_aging_ar fa
  JOIN dim_cabang c ON c.cabang_id = fa.cabang_id
  CROSS JOIN max_ar m
  WHERE m.dt IS NOT NULL AND fa.tanggal_snapshot = m.dt
  GROUP BY c.nama_cabang
)
SELECT
  SUM(overdue_ar) AS total_overdue_ar,
  SUM(total_ar) AS grand_total_ar,
  ROUND((SUM(overdue_ar) / NULLIF(SUM(total_ar), 0)) * 100, 1) AS overdue_pct,
  (SELECT nama_cabang FROM cabang_ar ORDER BY overdue_ar DESC LIMIT 1) AS top_cabang
FROM cabang_ar
HAVING SUM(overdue_ar) > 0;
`.trim();

const SQL_ANOMALI_OMZET = `
WITH max_dt AS (
  SELECT MAX(tanggal) AS dt FROM fact_penjualan
),
cabang_perf AS (
  SELECT
    c.nama_cabang,
    SUM(CASE WHEN fp.tanggal > m.dt - INTERVAL '30 days' THEN fp.omzet_bersih ELSE 0 END) AS curr_omzet,
    SUM(CASE WHEN fp.tanggal <= m.dt - INTERVAL '30 days' AND fp.tanggal > m.dt - INTERVAL '90 days' THEN fp.omzet_bersih ELSE 0 END) / 2.0 AS avg_omzet
  FROM fact_penjualan fp
  JOIN dim_cabang c ON c.cabang_id = fp.cabang_id
  CROSS JOIN max_dt m
  WHERE m.dt IS NOT NULL AND fp.tanggal > m.dt - INTERVAL '90 days'
  GROUP BY c.nama_cabang
)
SELECT
  nama_cabang,
  curr_omzet,
  avg_omzet,
  ROUND(((curr_omzet - avg_omzet) / NULLIF(avg_omzet, 0)) * 100, 1) AS change_pct
FROM cabang_perf
WHERE avg_omzet > 0
  AND ((curr_omzet - avg_omzet) / avg_omzet) < -0.15
ORDER BY change_pct ASC
LIMIT 1;
`.trim();

function toNumber(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "string") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function formatIdrCompact(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) {
    return `Rp ${(amount / 1_000_000_000).toFixed(1)} M`;
  }
  if (abs >= 1_000_000) {
    return `Rp ${(amount / 1_000_000).toFixed(1)} Jt`;
  }
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

const VALID_CATEGORIES = new Set<InsightCategory>(["retur", "inventory", "aging_ar", "omzet"]);
const VALID_SEVERITIES = new Set<InsightSeverity>(["high", "medium", "low"]);

function isValidInsight(item: unknown): item is ProactiveInsight {
  if (!item || typeof item !== "object") return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    obj.id.trim().length > 0 &&
    typeof obj.category === "string" &&
    VALID_CATEGORIES.has(obj.category as InsightCategory) &&
    typeof obj.severity === "string" &&
    VALID_SEVERITIES.has(obj.severity as InsightSeverity) &&
    typeof obj.title === "string" &&
    obj.title.trim().length > 0 &&
    typeof obj.metric === "string" &&
    obj.metric.trim().length > 0 &&
    typeof obj.summary === "string" &&
    obj.summary.trim().length > 0 &&
    typeof obj.suggestedPrompt === "string" &&
    obj.suggestedPrompt.trim().length > 0
  );
}

function parseSynthesizedInsights(raw: string): ProactiveInsight[] | null {
  try {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed: unknown = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return null;
    const valid = parsed.filter(isValidInsight).slice(0, 5);
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

async function synthesizeWithLlm(
  llm: LLMProvider,
  deterministicInsights: ProactiveInsight[]
): Promise<ProactiveInsight[]> {
  const prompt = [
    "Anda adalah analis bisnis DWH CSAP. Berdasarkan sinyal anomali terkurasi berikut, korelasikan pola lintas-domain (retur, inventory, aging_ar, omzet), urutkan berdasarkan dampak bisnis tertinggi, dan kembalikan array JSON berisi 3-5 kartu ProactiveInsight.",
    "Setiap objek JSON wajib memiliki field: id (string), category ('retur'|'inventory'|'aging_ar'|'omzet'), severity ('high'|'medium'|'low'), title (string), metric (string), summary (string), suggestedPrompt (string).",
    "Kembalikan HANYA array JSON yang valid tanpa teks tambahan.",
  ].join("\n");

  const rows = deterministicInsights.map((item) => ({ ...item }));
  const rawResponse = await llm.summarizeResult(prompt, "CURATED_DWH_SCAN", rows);
  const synthesized = parseSynthesizedInsights(rawResponse);
  return synthesized ?? deterministicInsights;
}

export async function getProactiveInsights(
  db: DwhClient,
  options?: ProactiveInsightsOptions
): Promise<ProactiveInsightsResult> {
  const forceRefresh = options?.forceRefresh ?? false;
  if (!forceRefresh && cachedResult && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedResult;
  }

  const [returRes, stockRes, arRes, omzetRes] = await Promise.allSettled([
    db.executeQuery(SQL_LONJAKAN_RETUR),
    db.executeQuery(SQL_STOK_KRITIS_DEAD_STOCK),
    db.executeQuery(SQL_AGING_AR),
    db.executeQuery(SQL_ANOMALI_OMZET),
  ]);

  const insights: ProactiveInsight[] = [];

  if (returRes.status === "fulfilled" && returRes.value.rows.length > 0) {
    const row = returRes.value.rows[0];
    const cabang = String(row.nama_cabang ?? "Cabang");
    const growthPct = toNumber(row.growth_pct);
    const currRetur = toNumber(row.curr_retur);
    insights.push({
      id: "insight-retur",
      category: "retur",
      severity: growthPct >= 40 ? "high" : "medium",
      title: `Lonjakan Retur di ${cabang}`,
      metric: `+${growthPct}%`,
      summary: `Nilai retur ${cabang} naik ${growthPct}% (${formatIdrCompact(currRetur)}) dalam 30 hari terakhir dibanding periode sebelumnya.`,
      suggestedPrompt: `Kenapa retur penjualan di cabang ${cabang} melonjak ${growthPct}% dalam 30 hari terakhir? Pecah berdasarkan divisi dan SKU utama.`,
    });
  }

  if (stockRes.status === "fulfilled" && stockRes.value.rows.length > 0) {
    const row = stockRes.value.rows[0];
    const kritis = toNumber(row.stok_kritis_count);
    const dead = toNumber(row.dead_stock_count);
    if (kritis > 0 || dead > 0) {
      insights.push({
        id: "insight-inventory",
        category: "inventory",
        severity: kritis >= 10 ? "high" : "medium",
        title: "Stok Kritis & Dead Stock",
        metric: `${kritis} Kritis / ${dead} Dead`,
        summary: `Terdapat ${kritis} SKU-cabang dengan DOI < 7 hari dan ${dead} item tanpa penjualan > 90 hari.`,
        suggestedPrompt: "Tampilkan daftar SKU dengan stok kritis (DOI < 7 hari) dan dead stock (> 90 hari tanpa penjualan) per cabang.",
      });
    }
  }

  if (arRes.status === "fulfilled" && arRes.value.rows.length > 0) {
    const row = arRes.value.rows[0];
    const overdueAr = toNumber(row.total_overdue_ar);
    const overduePct = toNumber(row.overdue_pct);
    const topCabang = String(row.top_cabang ?? "Cabang Utama");
    if (overdueAr > 0) {
      insights.push({
        id: "insight-aging-ar",
        category: "aging_ar",
        severity: overduePct >= 25 ? "high" : "medium",
        title: "Aging AR Berisiko (>60 Hari)",
        metric: formatIdrCompact(overdueAr),
        summary: `Piutang jatuh tempo > 60 hari mencapai ${formatIdrCompact(overdueAr)} (${overduePct}% dari total AR), tertinggi di ${topCabang}.`,
        suggestedPrompt: `Analisis piutang aging > 60 hari dan > 90 hari per cabang dan pelanggan terbesar, terutama di ${topCabang}.`,
      });
    }
  }

  if (omzetRes.status === "fulfilled" && omzetRes.value.rows.length > 0) {
    const row = omzetRes.value.rows[0];
    const cabang = String(row.nama_cabang ?? "Cabang");
    const changePct = toNumber(row.change_pct);
    const currOmzet = toNumber(row.curr_omzet);
    insights.push({
      id: "insight-omzet",
      category: "omzet",
      severity: changePct <= -25 ? "high" : "medium",
      title: `Penurunan Omzet ${cabang}`,
      metric: `${changePct}%`,
      summary: `Omzet bersih ${cabang} turun ${Math.abs(changePct)}% menjadi ${formatIdrCompact(currOmzet)} dibanding rata-rata 60 hari sebelumnya.`,
      suggestedPrompt: `Kenapa omzet cabang ${cabang} turun ${Math.abs(changePct)}% dalam 30 hari terakhir? Pecah berdasarkan divisi dan pelanggan.`,
    });
  }

  let finalInsights = insights.slice(0, 5);

  if (options?.llm && finalInsights.length > 0) {
    try {
      finalInsights = await synthesizeWithLlm(options.llm, finalInsights);
    } catch {
      // Fall back to deterministic insight cards if LLM synthesis fails
    }
  }

  const result: ProactiveInsightsResult = {
    insights: finalInsights,
    generatedAt: new Date().toISOString(),
  };

  cachedResult = result;
  cachedAt = Date.now();

  return result;
}
