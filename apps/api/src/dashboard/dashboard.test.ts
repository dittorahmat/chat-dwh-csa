import { describe, expect, it, mock } from "bun:test";
import { createApp, type DwhClient } from "../app";
import type { LLMProvider } from "../llm/provider";
import { validateSQL } from "../sql/validator";
import { injectSlicerFilters } from "./slicer";
import type { DashboardSpec } from "./types";

describe("Dashboard Spec, Slicer & Executor", () => {
  it("validateSQL supports defaultLimit: 500 for table widgets while keeping read-only checks", () => {
    const res = validateSQL("SELECT cabang, omzet_bersih FROM fact_penjualan", undefined, {
      defaultLimit: 500,
    });
    expect(res.valid).toBe(true);
    expect(res.sql).toBe("SELECT cabang, omzet_bersih FROM fact_penjualan LIMIT 500");

    const unsafe = validateSQL("DELETE FROM fact_penjualan", undefined, { defaultLimit: 500 });
    expect(unsafe.valid).toBe(false);
    expect(unsafe.reason).toBe("non_select");
  });

  it("injectSlicerFilters safely injects schema-aware WHERE predicates before GROUP BY / ORDER BY / LIMIT", () => {
    const baseSql = "SELECT cabang_id, SUM(omzet_bersih) AS total FROM fact_penjualan GROUP BY cabang_id LIMIT 100";
    const filtered = injectSlicerFilters(baseSql, {
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      cabang: "Jakarta's",
      divisi: "FMCG",
    });

    expect(filtered).toBe(
      "SELECT cabang_id, SUM(omzet_bersih) AS total FROM fact_penjualan WHERE tanggal >= '2026-01-01' AND tanggal <= '2026-01-31' AND cabang_id IN (SELECT cabang_id FROM dim_cabang WHERE nama_cabang = 'Jakarta''s') AND divisi_id IN (SELECT divisi_id FROM dim_divisi WHERE nama_divisi = 'FMCG') GROUP BY cabang_id LIMIT 100"
    );
  });

  it("injectSlicerFilters uses joined dim_cabang/dim_divisi columns and fact-specific date columns", () => {
    const joinedSql =
      "SELECT c.nama_cabang, SUM(s.nilai_stok) AS total FROM fact_inventory s JOIN dim_cabang c ON s.cabang_id = c.cabang_id GROUP BY c.nama_cabang";
    const filtered = injectSlicerFilters(joinedSql, {
      dateFrom: "2026-02-01",
      cabang: "Bandung",
      divisi: "Pharma",
    });

    expect(filtered).toBe(
      "SELECT c.nama_cabang, SUM(s.nilai_stok) AS total FROM fact_inventory s JOIN dim_cabang c ON s.cabang_id = c.cabang_id WHERE tanggal_snapshot >= '2026-02-01' AND nama_cabang = 'Bandung' AND divisi_id IN (SELECT divisi_id FROM dim_divisi WHERE nama_divisi = 'Pharma') GROUP BY c.nama_cabang"
    );

    const poSql = "SELECT COUNT(*) FROM fact_purchasing JOIN dim_divisi ON fact_purchasing.divisi_id = dim_divisi.divisi_id";
    expect(injectSlicerFilters(poSql, { dateTo: "2026-03-01", divisi: "Consumer" })).toBe(
      "SELECT COUNT(*) FROM fact_purchasing JOIN dim_divisi ON fact_purchasing.divisi_id = dim_divisi.divisi_id WHERE tanggal_po <= '2026-03-01' AND dim_divisi.nama_divisi = 'Consumer'"
    );
  });

  it("injectSlicerFilters preserves existing WHERE clause and ignores malformed dates", () => {
    const baseSql = "SELECT * FROM fact_penjualan WHERE status = 'PAID' LIMIT 500";
    const filtered = injectSlicerFilters(baseSql, {
      dateFrom: "2026-01-01; DROP TABLE fact_penjualan",
      cabang: "Surabaya",
    });

    expect(filtered).toBe(
      "SELECT * FROM fact_penjualan WHERE (cabang_id IN (SELECT cabang_id FROM dim_cabang WHERE nama_cabang = 'Surabaya')) AND status = 'PAID' LIMIT 500"
    );
  });

  it("POST /api/chat in dashboard mode generates multi-widget DashboardSpec and executes widget SQL", async () => {
    const executedSqls: string[] = [];
    const mockDb: DwhClient = {
      ping: mock(async () => true),
      executeQuery: mock(async (sql: string) => {
        executedSqls.push(sql);
        if (sql.includes("LIMIT 500")) {
          return { columns: ["cabang", "omzet_bersih"], rows: [{ cabang: "Jakarta", omzet_bersih: 1000 }] };
        }
        return { columns: ["total_omzet"], rows: [{ total_omzet: 5000 }] };
      }),
    };

    const generatedSpec: DashboardSpec = {
      title: "Dashboard Penjualan",
      summary: "Ringkasan penjualan per cabang.",
      widgets: [
        {
          id: "kpi-1",
          type: "kpi",
          title: "Total Omzet",
          sql: "SELECT SUM(omzet_bersih) AS total_omzet FROM fact_penjualan",
          valueKey: "total_omzet",
          format: "currency",
        },
        {
          id: "tbl-1",
          type: "table",
          title: "Detail Cabang",
          sql: "SELECT cabang, omzet_bersih FROM fact_penjualan",
        },
      ],
    };

    const mockLlm: LLMProvider = {
      generateSQL: mock(async () => ""),
      summarizeResult: mock(async () => ""),
      generateDashboard: mock(async () => generatedSpec),
    };

    const app = createApp(mockDb, mockLlm);
    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Buatkan dashboard penjualan", mode: "dashboard" }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { answer: string; dashboard: DashboardSpec };
    expect(body.answer).toBe("Ringkasan penjualan per cabang.");
    expect(body.dashboard.widgets).toHaveLength(2);
    expect(body.dashboard.widgets[0].sql).toContain("LIMIT 100");
    expect(body.dashboard.widgets[1].sql).toContain("LIMIT 500");
    expect(body.dashboard.widgets[0].rows).toEqual([{ total_omzet: 5000 }]);
    expect(executedSqls).toHaveLength(2);
  });

  it("POST /api/chat with currentDashboard forwards context to generateDashboard for edit-via-chat", async () => {
    const mockDb: DwhClient = {
      ping: mock(async () => true),
      executeQuery: mock(async () => ({ columns: ["total"], rows: [{ total: 42 }] })),
    };

    const currentDashboard: DashboardSpec = {
      title: "Dashboard Awal",
      widgets: [
        { id: "kpi-1", type: "kpi", title: "Omzet", sql: "SELECT SUM(omzet_bersih) AS total FROM fact_penjualan" },
      ],
    };

    const generateDashboardMock = mock(async (_q: string, _sys: string, _hist: unknown, curr?: DashboardSpec) => ({
      title: curr?.title ?? "Updated",
      summary: "Widget baru ditambahkan.",
      widgets: [
        ...(curr?.widgets ?? []),
        { id: "kpi-2", type: "kpi" as const, title: "Retur", sql: "SELECT SUM(retur) AS total FROM fact_penjualan" },
      ],
    }));

    const mockLlm: LLMProvider = {
      generateSQL: mock(async () => ""),
      summarizeResult: mock(async () => ""),
      generateDashboard: generateDashboardMock,
    };

    const app = createApp(mockDb, mockLlm);
    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Tambahkan KPI Retur",
        currentDashboard,
      }),
    });

    expect(res.status).toBe(200);
    expect(generateDashboardMock).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { dashboard: DashboardSpec };
    expect(body.dashboard.widgets).toHaveLength(2);
  });

  it("POST /api/chat with mode: 'dashboard' falls back to generateSQL and returns 200 when generateDashboard throws", async () => {
    const mockDb: DwhClient = {
      ping: mock(async () => true),
      executeQuery: mock(async () => ({ columns: ["total"], rows: [{ total: 123 }] })),
    };

    const generateDashboardMock = mock(async () => {
      throw new Error("Invalid JSON from LLM");
    });
    const generateSQLMock = mock(async () => "SELECT SUM(omzet_bersih) AS total FROM fact_penjualan");
    const summarizeResultMock = mock(async () => "Total omzet adalah 123.");

    const mockLlm: LLMProvider = {
      generateSQL: generateSQLMock,
      summarizeResult: summarizeResultMock,
      generateDashboard: generateDashboardMock,
    };

    const app = createApp(mockDb, mockLlm);
    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Buatkan dashboard penjualan",
        mode: "dashboard",
      }),
    });

    expect(res.status).toBe(200);
    expect(generateDashboardMock).toHaveBeenCalledTimes(1);
    expect(generateSQLMock).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { answer: string; sql?: string };
    expect(body.answer).toBe("Total omzet adalah 123.");
  });

  it("POST /api/dashboard/query re-executes widget SQL with SlicerState WHERE injection", async () => {
    const executedSqls: string[] = [];
    const mockDb: DwhClient = {
      ping: mock(async () => true),
      executeQuery: mock(async (sql: string) => {
        executedSqls.push(sql);
        return { columns: ["total"], rows: [{ total: 999 }] };
      }),
    };
    const mockLlm: LLMProvider = {
      generateSQL: mock(async () => ""),
      summarizeResult: mock(async () => ""),
    };

    const app = createApp(mockDb, mockLlm);
    const res = await app.request("/api/dashboard/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        widgets: [
          {
            id: "kpi-1",
            type: "kpi",
            title: "Omzet",
            sql: "SELECT SUM(omzet_bersih) AS total FROM fact_penjualan",
          },
          {
            id: "bad-1",
            type: "table",
            title: "Unsafe",
            sql: "DROP TABLE fact_penjualan",
          },
        ],
        slicer: {
          dateFrom: "2026-01-01",
          cabang: "Bandung",
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { widgets: Array<{ id: string; sql: string; error?: string; rows?: unknown[] }> };
    expect(body.widgets).toHaveLength(2);
    expect(body.widgets[0].rows).toEqual([{ total: 999 }]);
    expect(body.widgets[0].sql).toBe("SELECT SUM(omzet_bersih) AS total FROM fact_penjualan");
    expect(executedSqls[0]).toContain(
      "WHERE tanggal >= '2026-01-01' AND cabang_id IN (SELECT cabang_id FROM dim_cabang WHERE nama_cabang = 'Bandung')"
    );
    expect(body.widgets[1].error).toBeDefined();
    expect(executedSqls).toHaveLength(1);
  });
});
