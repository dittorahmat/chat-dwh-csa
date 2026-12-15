import { describe, expect, it } from "bun:test";
import { createApp } from "../app";
import type { LLMProvider } from "../llm/provider";
import { SemanticDictionary } from "../semantic/dictionary";
import {
  buildDrillDownSynthesisPrompt,
  executeAutoDrillDown,
  isEvaluativeOrComparativeQuestion,
} from "./drilldown";

describe("isEvaluativeOrComparativeQuestion", () => {
  it("detects Indonesian evaluative and comparative keywords", () => {
    expect(isEvaluativeOrComparativeQuestion("Kenapa omzet cabang Jakarta turun?")).toBe(true);
    expect(isEvaluativeOrComparativeQuestion("Mengapa retur bulan ini naik?")).toBe(true);
    expect(isEvaluativeOrComparativeQuestion("Apa penyebab penurunan margin?")).toBe(true);
    expect(isEvaluativeOrComparativeQuestion("Bandingkan omzet divisi A vs divisi B")).toBe(true);
    expect(isEvaluativeOrComparativeQuestion("Apakah ada anomali stok?")).toBe(true);
  });

  it("returns false for simple factual or listing questions", () => {
    expect(isEvaluativeOrComparativeQuestion("Berapa total omzet bulan ini?")).toBe(false);
    expect(isEvaluativeOrComparativeQuestion("Tampilkan daftar 10 pelanggan teratas")).toBe(false);
    expect(isEvaluativeOrComparativeQuestion("")).toBe(false);
  });
});

describe("executeAutoDrillDown", () => {
  const semanticDictionary = new SemanticDictionary();
  const systemPrompt = semanticDictionary.buildSystemPrompt();

  it("skips drill-down for non-evaluative questions", async () => {
    let called = false;
    const llm: LLMProvider = {
      generateSQL: async () => {
        called = true;
        return "SELECT 1";
      },
      summarizeResult: async () => "ok",
    };

    const result = await executeAutoDrillDown({
      message: "Berapa total omzet bulan ini?",
      primarySql: "SELECT SUM(net_sales) FROM fact_sales",
      systemPrompt,
      llm,
      semanticDictionary,
      executeQuery: async () => ({ rows: [], columns: [] }),
    });

    expect(result.triggered).toBe(false);
    expect(result.breakdowns).toEqual([]);
    expect(called).toBe(false);
  });

  it("enforces read-only SQL guardrails on every sub-query", async () => {
    const executedSqls: string[] = [];
    let callCount = 0;
    const llm: LLMProvider = {
      generateSQL: async () => {
        callCount += 1;
        if (callCount === 1) {
          return "DROP TABLE fact_sales;";
        }
        return "SELECT table_name FROM information_schema.tables";
      },
      summarizeResult: async () => "ok",
    };

    const result = await executeAutoDrillDown({
      message: "Kenapa omzet turun?",
      primarySql: "SELECT SUM(net_sales) FROM fact_sales",
      systemPrompt,
      llm,
      semanticDictionary,
      executeQuery: async (sql) => {
        executedSqls.push(sql);
        return { rows: [], columns: [] };
      },
    });

    expect(result.triggered).toBe(true);
    expect(result.breakdowns).toEqual([]);
    expect(executedSqls).toEqual([]);
  });

  it("degrades gracefully when one secondary query fails", async () => {
    let callCount = 0;
    const llm: LLMProvider = {
      generateSQL: async () => {
        callCount += 1;
        if (callCount === 1) {
          return "SELECT d.nama_divisi, SUM(f.omzet_bersih) AS total FROM fact_penjualan f JOIN dim_divisi d ON d.divisi_id = f.divisi_id GROUP BY d.nama_divisi LIMIT 10";
        }
        return "SELECT p.nama_principal, SUM(f.omzet_bersih) AS total FROM fact_penjualan f JOIN dim_principal p ON p.principal_id = f.principal_id GROUP BY p.nama_principal LIMIT 10";
      },
      summarizeResult: async () => "ok",
    };

    const result = await executeAutoDrillDown({
      message: "Kenapa omzet cabang turun?",
      primarySql: "SELECT c.nama_cabang, SUM(f.omzet_bersih) AS total FROM fact_penjualan f JOIN dim_cabang c ON c.cabang_id = f.cabang_id GROUP BY c.nama_cabang",
      systemPrompt,
      llm,
      semanticDictionary,
      executeQuery: async (sql) => {
        if (sql.includes("dim_principal")) {
          throw new Error("Simulated timeout on secondary query");
        }
        return {
          rows: [{ nama_divisi: "Bahan Bangunan", total: 1200000 }],
          columns: ["nama_divisi", "total"],
        };
      },
    });

    expect(result.triggered).toBe(true);
    expect(result.breakdowns.length).toBe(1);
    expect(result.breakdowns[0]?.rows[0]?.nama_divisi).toBe("Bahan Bangunan");
  });
});

describe("POST /api/chat auto drill-down integration", () => {
  it("executes primary + up to 2 breakdown queries and passes combined context to summarizeResult", async () => {
    const executedSqls: string[] = [];
    let capturedSummaryQuestion = "";
    let genCall = 0;

    const llm: LLMProvider = {
      generateSQL: async () => {
        genCall += 1;
        if (genCall === 1) {
          return "SELECT f.tanggal_id, SUM(f.omzet_bersih) AS omzet FROM fact_penjualan f GROUP BY f.tanggal_id LIMIT 6";
        }
        if (genCall === 2) {
          return "SELECT d.nama_divisi, SUM(f.omzet_bersih) AS omzet FROM fact_penjualan f JOIN dim_divisi d ON d.divisi_id = f.divisi_id GROUP BY d.nama_divisi LIMIT 5";
        }
        return "SELECT p.nama_principal, SUM(f.omzet_bersih) AS omzet FROM fact_penjualan f JOIN dim_principal p ON p.principal_id = f.principal_id GROUP BY p.nama_principal LIMIT 5";
      },
      summarizeResult: async (question) => {
        capturedSummaryQuestion = question;
        return "Penurunan omzet terutama disumbang oleh Divisi Bahan Bangunan. Saran: evaluasi stok dan promo.";
      },
    };

    const app = createApp(
      {
        ping: async () => true,
        executeQuery: async (sql) => {
          executedSqls.push(sql);
          if (sql.includes("dim_divisi")) {
            return { rows: [{ nama_divisi: "Bahan Bangunan", omzet: 500 }], columns: ["nama_divisi", "omzet"] };
          }
          if (sql.includes("dim_principal")) {
            return { rows: [{ nama_principal: "PT ABC", omzet: 300 }], columns: ["nama_principal", "omzet"] };
          }
          return { rows: [{ tanggal_id: "202601", omzet: 1000 }], columns: ["tanggal_id", "omzet"] };
        },
      },
      llm
    );

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Kenapa omzet bulan ini turun?" }),
    });

    expect(res.status).toBe(200);
    expect(executedSqls.length).toBe(3);
    expect(capturedSummaryQuestion).toContain("Konteks Drill-Down Otomatis");
    expect(capturedSummaryQuestion).toContain("Bahan Bangunan");
    expect(capturedSummaryQuestion).toContain("PT ABC");
  });

  it("buildDrillDownSynthesisPrompt returns original message when breakdowns are empty", () => {
    expect(buildDrillDownSynthesisPrompt("Kenapa turun?", [])).toBe("Kenapa turun?");
  });
});
