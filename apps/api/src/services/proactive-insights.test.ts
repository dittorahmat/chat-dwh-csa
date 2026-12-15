import { beforeEach, describe, expect, it } from "bun:test";
import { createApp, type DwhClient } from "../app";
import type { LLMProvider } from "../llm/provider";
import { clearProactiveInsightsCache, getProactiveInsights } from "./proactive-insights";

beforeEach(() => {
  clearProactiveInsightsCache();
});

describe("getProactiveInsights", () => {
  it("returns structured insight cards for all 4 anomaly categories", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        if (sql.includes("period_retur")) {
          return {
            columns: ["nama_cabang", "curr_retur", "prev_retur", "growth_pct"],
            rows: [{ nama_cabang: "Jakarta", curr_retur: 45_000_000, prev_retur: 30_000_000, growth_pct: 50 }],
          };
        }
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 12, dead_stock_count: 5 }],
          };
        }
        if (sql.includes("total_overdue_ar")) {
          return {
            columns: ["total_overdue_ar", "grand_total_ar", "overdue_pct", "top_cabang"],
            rows: [{ total_overdue_ar: 1_200_000_000, grand_total_ar: 4_000_000_000, overdue_pct: 30, top_cabang: "Surabaya" }],
          };
        }
        if (sql.includes("cabang_perf")) {
          return {
            columns: ["nama_cabang", "curr_omzet", "avg_omzet", "change_pct"],
            rows: [{ nama_cabang: "Bandung", curr_omzet: 750_000_000, avg_omzet: 1_000_000_000, change_pct: -25 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const { insights, generatedAt } = await getProactiveInsights(mockDb);
    expect(generatedAt).toBeTruthy();
    expect(insights).toHaveLength(4);
    expect(insights.map((i) => i.category)).toEqual(["retur", "inventory", "aging_ar", "omzet"]);
    for (const card of insights) {
      expect(card.id).toBeTruthy();
      expect(["high", "medium", "low"]).toContain(card.severity);
      expect(card.title).toBeTruthy();
      expect(card.metric).toBeTruthy();
      expect(card.summary).toBeTruthy();
      expect(card.suggestedPrompt).toBeTruthy();
    }
  });

  it("handles empty results gracefully", async () => {
    const emptyDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({ columns: [], rows: [] }),
    };

    const { insights } = await getProactiveInsights(emptyDb);
    expect(insights).toEqual([]);
  });

  it("degrades gracefully when one query throws", async () => {
    const partialFailDb: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        if (sql.includes("period_retur")) {
          throw new Error("DB timeout");
        }
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 3, dead_stock_count: 0 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const { insights } = await getProactiveInsights(partialFailDb);
    expect(insights).toHaveLength(1);
    expect(insights[0].category).toBe("inventory");
  });

  it("caches results for 24 hours and bypasses cache on forceRefresh", async () => {
    let queryCalls = 0;
    const db: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        queryCalls += 1;
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 5, dead_stock_count: 1 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const first = await getProactiveInsights(db);
    expect(queryCalls).toBe(4);

    const second = await getProactiveInsights(db);
    expect(queryCalls).toBe(4);
    expect(second.generatedAt).toBe(first.generatedAt);
    expect(second.insights).toEqual(first.insights);

    await getProactiveInsights(db, { forceRefresh: true });
    expect(queryCalls).toBe(8);
  });

  it("enriches insights via LLM synthesis when llm is provided", async () => {
    const db: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 12, dead_stock_count: 5 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const mockLlm: LLMProvider = {
      generateSQL: async () => "",
      summarizeResult: async () =>
        JSON.stringify([
          {
            id: "ai-1",
            category: "inventory",
            severity: "high",
            title: "Risiko Kehabisan Stok & Modal Tertahan",
            metric: "12 Kritis / 5 Dead",
            summary: "Korelasi stok kritis dan dead stock membutuhkan realokasi segera.",
            suggestedPrompt: "Analisis SKU stok kritis dan dead stock per cabang.",
          },
        ]),
    };

    const { insights } = await getProactiveInsights(db, { llm: mockLlm });
    expect(insights).toHaveLength(1);
    expect(insights[0].id).toBe("ai-1");
    expect(insights[0].title).toBe("Risiko Kehabisan Stok & Modal Tertahan");
  });

  it("falls back to deterministic insights when LLM throws or returns invalid JSON", async () => {
    const db: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 4, dead_stock_count: 2 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const failingLlm: LLMProvider = {
      generateSQL: async () => "",
      summarizeResult: async () => {
        throw new Error("LLM rate limit");
      },
    };

    const res1 = await getProactiveInsights(db, { llm: failingLlm });
    expect(res1.insights).toHaveLength(1);
    expect(res1.insights[0].id).toBe("insight-inventory");

    clearProactiveInsightsCache();

    const invalidJsonLlm: LLMProvider = {
      generateSQL: async () => "",
      summarizeResult: async () => "not valid json",
    };

    const res2 = await getProactiveInsights(db, { llm: invalidJsonLlm });
    expect(res2.insights).toHaveLength(1);
    expect(res2.insights[0].id).toBe("insight-inventory");
  });
});

describe("GET /api/insights/proactive", () => {
  it("returns 200 with insights array and generatedAt", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async (sql: string) => {
        if (sql.includes("stok_kritis_count")) {
          return {
            columns: ["stok_kritis_count", "dead_stock_count"],
            rows: [{ stok_kritis_count: 4, dead_stock_count: 2 }],
          };
        }
        return { columns: [], rows: [] };
      },
    };

    const app = createApp(mockDb, {
      generateSQL: async () => "",
      summarizeResult: async () => "invalid",
    });
    const res = await app.request("/api/insights/proactive?refresh=true");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { insights: unknown[]; generatedAt: string };
    expect(Array.isArray(body.insights)).toBe(true);
    expect(body.insights).toHaveLength(1);
    expect(typeof body.generatedAt).toBe("string");
  });
});
