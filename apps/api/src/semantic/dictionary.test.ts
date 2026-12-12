import { describe, expect, it } from "bun:test";
import { SemanticDictionary } from "./dictionary";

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
      "fact_penjualan",
      "fact_inventory",
    ];

    for (const table of tables) {
      expect(prompt).toContain(table);
    }
  });

  it("includes KPI formulas for omzet_bersih, gross_margin, stok_tersedia, and dead_stock", () => {
    const dict = new SemanticDictionary();
    const prompt = dict.buildSystemPrompt();

    expect(prompt).toContain("omzet_bersih");
    expect(prompt).toContain("gross_margin");
    expect(prompt).toContain("stok_tersedia");
    expect(prompt).toContain("dead_stock");
  });

  it("includes few-shot Indonesian and mixed ID-EN SQL examples", () => {
    const dict = new SemanticDictionary();
    const prompt = dict.buildSystemPrompt();

    expect(prompt).toContain("SELECT");
    expect(prompt).toContain("LIMIT");
  });
});
