import { describe, expect, it } from "bun:test";
import { validateSQL } from "./validator";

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
});
