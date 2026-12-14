import { describe, expect, it } from "bun:test";
import { isDataAvailabilityQuestion, SemanticDictionary } from "./dictionary";

describe("SemanticDictionary", () => {
  it("includes all 7 DWH tables in the generated system prompt", () => {
    const dict = new SemanticDictionary();
    const prompt = dict.buildSystemPrompt();

    const tables = [
      "dim_cabang",
      "dim_divisi",
      "dim_sku",
      "dim_pelanggan",
      "dim_salesman",
      "dim_principal",
      "fact_penjualan",
      "fact_inventory",
      "fact_purchasing",
      "fact_aging_ar",
    ];

    for (const table of tables) {
      expect(prompt).toContain(table);
    }
  });

  it("includes KPI formulas for omzet_bersih, gross_margin, stok_tersedia, dead_stock, lead_time, and aging_ar", () => {
    const dict = new SemanticDictionary();
    const prompt = dict.buildSystemPrompt();

    expect(prompt).toContain("omzet_bersih");
    expect(prompt).toContain("gross_margin");
    expect(prompt).toContain("stok_tersedia");
    expect(prompt).toContain("dead_stock");
    expect(prompt).toContain("lead_time");
    expect(prompt).toContain("aging_ar");
  });

  it("includes few-shot Indonesian and mixed ID-EN SQL examples", () => {
    const dict = new SemanticDictionary();
    const prompt = dict.buildSystemPrompt();

    expect(prompt).toContain("SELECT");
    expect(prompt).toContain("LIMIT");
  });

  it("buildDataAvailabilitySummary lists exposed models and metrics without leaking unexposed columns", () => {
    const dict = new SemanticDictionary();
    const summary = dict.buildDataAvailabilitySummary();

    expect(summary).toContain("fact_penjualan");
    expect(summary).toContain("dim_cabang");
    expect(summary).toContain("omzet_bersih");
    expect(summary).not.toContain("secret_margin");
  });

  it("isDataAvailabilityQuestion detects meta/exploratory data questions", () => {
    expect(isDataAvailabilityQuestion("kita punya akses data apa saja?")).toBe(true);
    expect(isDataAvailabilityQuestion("Tabel apa saja yang tersedia di DWH?")).toBe(true);
    expect(isDataAvailabilityQuestion("Berapa total omzet bersih per divisi?")).toBe(false);
  });
});
