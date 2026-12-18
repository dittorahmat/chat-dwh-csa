import { describe, expect, it } from "bun:test";
import { validateSQL } from "./validator";
import { parseMdlModelsYaml, validateMdlRegistry } from "../semantic/mdl";

describe("SQLValidator", () => {
  it("accepts a valid SELECT query and appends LIMIT 100 when missing", () => {
    const result = validateSQL("SELECT nama_divisi, SUM(omzet_bersih) FROM fact_penjualan GROUP BY nama_divisi");
    expect(result.valid).toBe(true);
    expect(result.sql).toBe(
      "SELECT nama_divisi, SUM(omzet_bersih) FROM fact_penjualan GROUP BY nama_divisi LIMIT 100"
    );
  });

  it("preserves existing LIMIT clause without adding another", () => {
    const result = validateSQL("SELECT * FROM dim_cabang LIMIT 10");
    expect(result.valid).toBe(true);
    expect(result.sql).toBe("SELECT * FROM dim_cabang LIMIT 10");
  });

  it("strips markdown sql code fences and trailing semicolon", () => {
    const result = validateSQL("```sql\nSELECT * FROM dim_divisi;\n```");
    expect(result.valid).toBe(true);
    expect(result.sql).toBe("SELECT * FROM dim_divisi LIMIT 100");
  });

  it("rejects non-SELECT statements like INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE, GRANT, REVOKE", () => {
    const forbidden = [
      "INSERT INTO dim_cabang VALUES (1, 'JKT', 'Jakarta', 'Jawa')",
      "UPDATE dim_cabang SET nama_cabang = 'X'",
      "DELETE FROM fact_penjualan",
      "DROP TABLE fact_penjualan",
      "ALTER TABLE dim_sku ADD COLUMN x TEXT",
      "TRUNCATE TABLE fact_inventory",
      "CREATE TABLE evil (id INT)",
      "GRANT ALL ON fact_penjualan TO public",
      "REVOKE SELECT ON fact_penjualan FROM csap_readonly",
    ];

    for (const sql of forbidden) {
      const result = validateSQL(sql);
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    }
  });

  it("rejects multiple statements separated by semicolon", () => {
    const result = validateSQL("SELECT * FROM dim_cabang; DROP TABLE dim_cabang");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("multiple");
  });

  it("rejects empty or non-SELECT queries", () => {
    expect(validateSQL("").valid).toBe(false);
    expect(validateSQL("EXPLAIN SELECT 1").valid).toBe(false);
  });

  it("rejects unexposed tables and hidden columns when MDL registry is provided", () => {
    const models = parseMdlModelsYaml(`
models:
  - name: fact_penjualan
    table: fact_penjualan
    columns:
      - name: omzet_bersih
        type: numeric
      - name: secret_margin
        type: numeric
        exposed: false
`);
    const registry = validateMdlRegistry(models, []);

    const ok = validateSQL("SELECT omzet_bersih FROM fact_penjualan LIMIT 10", registry);
    expect(ok.valid).toBe(true);

    const badTable = validateSQL("SELECT * FROM users LIMIT 10", registry);
    expect(badTable.valid).toBe(false);
    expect(badTable.error).toContain('table "users" is not exposed');

    const badCol = validateSQL("SELECT secret_margin FROM fact_penjualan LIMIT 10", registry);
    expect(badCol.valid).toBe(false);
    expect(badCol.error).toContain('column "fact_penjualan.secret_margin" is hidden');
  });

  it("allows EXTRACT(YEAR FROM alias.col) without mistaking alias for a table", () => {
    const registry = {
      models: new Map(),
      relationships: [],
      exposedColumnsByTable: new Map([
        ["fact_sales_targets", new Set(["target_id", "tanggal", "cabang_id", "target_omzet"])],
        ["dim_cabang", new Set(["cabang_id", "nama_cabang"])],
      ]),
    };
    const res = validateSQL(
      "SELECT c.nama_cabang, SUM(t.target_omzet) FROM fact_sales_targets t JOIN dim_cabang c ON c.cabang_id = t.cabang_id WHERE EXTRACT(YEAR FROM t.tanggal) = 2026 GROUP BY c.nama_cabang",
      registry
    );
    expect(res.valid).toBe(true);
  });

  it("still rejects unexposed tables in subqueries nested inside EXTRACT", () => {
    const registry = {
      models: new Map(),
      relationships: [],
      exposedColumnsByTable: new Map([
        ["fact_sales_targets", new Set(["target_id", "tanggal", "cabang_id", "target_omzet"])],
      ]),
    };
    const res = validateSQL(
      "SELECT SUM(target_omzet) FROM fact_sales_targets WHERE EXTRACT(YEAR FROM (SELECT created_at FROM users LIMIT 1)) = 2026",
      registry
    );
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("unexposed_table");
  });
});
