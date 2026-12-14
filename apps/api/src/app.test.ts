import { describe, expect, it } from "bun:test";
import { createApp, type DwhClient } from "./app";
import type { LLMProvider } from "./llm/provider";

const noopLlm: LLMProvider = {
  generateSQL: async () => "SELECT 1 LIMIT 1",
  summarizeResult: async () => "Ringkasan",
};

describe("CSAP DWH API", () => {
  it("GET /api/health returns 200 and ok when database is reachable", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({ rows: [], columns: [] }),
    };
    const app = createApp(mockDb, noopLlm);

    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: "ok", database: "connected" });
  });

  it("GET /api/health returns 503 when database is unreachable", async () => {
    const mockDb: DwhClient = {
      ping: async () => false,
      executeQuery: async () => ({ rows: [], columns: [] }),
    };
    const app = createApp(mockDb, noopLlm);

    const res = await app.request("/api/health");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ status: "error", database: "disconnected" });
  });

  it("POST /api/chat returns 400 when message is missing or empty", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({ rows: [], columns: [] }),
    };
    const app = createApp(mockDb, noopLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "   " }),
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/chat runs Text-to-SQL pipeline and returns { answer, sql, rows, columns }", async () => {
    const mockRows = [
      { nama_divisi: "Bahan Bangunan", total_omzet_bersih: "20510000.00" },
    ];
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({
        rows: mockRows,
        columns: ["nama_divisi", "total_omzet_bersih"],
      }),
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () =>
        "SELECT d.nama_divisi, SUM(f.omzet_bersih) AS total_omzet_bersih FROM fact_penjualan f JOIN dim_divisi d ON d.divisi_id = f.divisi_id GROUP BY d.nama_divisi",
      summarizeResult: async () => "Divisi Bahan Bangunan mencatat omzet bersih Rp 20.510.000.",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Tampilkan omzet bersih per divisi" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.answer).toContain("Bahan Bangunan");
    expect(body.sql).toContain("LIMIT 100");
    expect(body.rows).toEqual(mockRows);
    expect(body.columns).toEqual(["nama_divisi", "total_omzet_bersih"]);
    expect(body.chart).toEqual({
      type: "kpi",
      xKey: "nama_divisi",
      yKey: "total_omzet_bersih",
      title: "total_omzet_bersih by nama_divisi",
    });
  });

  it("POST /api/chat returns chart metadata when query returns 2+ rows with a numeric column", async () => {
    const mockRows = [
      { nama_divisi: "Bahan Bangunan", total_omzet_bersih: 20510000 },
      { nama_divisi: "FMCG", total_omzet_bersih: 15200000 },
    ];
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({
        rows: mockRows,
        columns: ["nama_divisi", "total_omzet_bersih"],
      }),
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () =>
        "SELECT d.nama_divisi, SUM(f.omzet_bersih) AS total_omzet_bersih FROM fact_penjualan f JOIN dim_divisi d ON d.divisi_id = f.divisi_id GROUP BY d.nama_divisi",
      summarizeResult: async () => "Ringkasan omzet per divisi.",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Bandingkan omzet per divisi" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.chart).toEqual({
      type: "bar",
      xKey: "nama_divisi",
      yKey: "total_omzet_bersih",
      title: "total_omzet_bersih by nama_divisi",
    });
  });

  it("POST /api/chat rejects unsafe non-SELECT SQL without executing query", async () => {
    let executed = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const unsafeLlm: LLMProvider = {
      generateSQL: async () => "DROP TABLE fact_penjualan",
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, unsafeLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hapus semua data penjualan" }),
    });
    expect(res.status).toBe(400);
    expect(executed).toBe(false);
  });

  it("POST /api/chat forwards conversation history to LLMProvider.generateSQL", async () => {
    let receivedHistory: unknown[] | undefined;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => ({
        rows: [{ nama_cabang: "Cabang Surabaya", total_piutang: "15100000.00" }],
        columns: ["nama_cabang", "total_piutang"],
      }),
    };
    const mockLlm: LLMProvider = {
      generateSQL: async (_question, _systemPrompt, history) => {
        receivedHistory = history;
        return "SELECT c.nama_cabang, SUM(fa.total_piutang) AS total_piutang FROM fact_aging_ar fa JOIN dim_cabang c ON c.cabang_id = fa.cabang_id WHERE c.nama_cabang ILIKE '%Surabaya%' GROUP BY c.nama_cabang LIMIT 100";
      },
      summarizeResult: async () => "Total piutang Cabang Surabaya adalah Rp 15.100.000.",
    };
    const app = createApp(mockDb, mockLlm);

    const history = [
      { role: "user" as const, content: "Tampilkan total piutang per cabang" },
      {
        role: "assistant" as const,
        content: "Berikut total piutang per cabang.",
        sql: "SELECT c.nama_cabang, SUM(fa.total_piutang) AS total_piutang FROM fact_aging_ar fa JOIN dim_cabang c ON c.cabang_id = fa.cabang_id GROUP BY c.nama_cabang LIMIT 100",
      },
    ];

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Filter khusus cabang Surabaya",
        history,
      }),
    });

    expect(res.status).toBe(200);
    expect(receivedHistory).toEqual(history);
  });

  it("POST /api/chat works end-to-end with LLM_PROVIDER=on-premise for generateSQL and summarize", async () => {
    const originalFetch = globalThis.fetch;
    const prevEnv = {
      LLM_PROVIDER: process.env.LLM_PROVIDER,
      LLM_BASE_URL: process.env.LLM_BASE_URL,
      LLM_MODEL: process.env.LLM_MODEL,
      LLM_API_KEY: process.env.LLM_API_KEY,
    };

    const fetchCalls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      fetchCalls.push(url);
      const isSqlCall = fetchCalls.length === 1;
      const content = isSqlCall
        ? "SELECT d.nama_divisi, SUM(f.omzet_bersih) AS total_omzet_bersih FROM fact_penjualan f JOIN dim_divisi d ON d.divisi_id = f.divisi_id GROUP BY d.nama_divisi"
        : "Divisi Bahan Bangunan mencatat total omzet bersih Rp 20.510.000.";
      return new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    process.env.LLM_PROVIDER = "on-premise";
    process.env.LLM_BASE_URL = "http://localhost:11434/v1";
    process.env.LLM_MODEL = "qwen2.5-coder:14b";
    process.env.LLM_API_KEY = "ollama";

    try {
      const mockRows = [
        { nama_divisi: "Bahan Bangunan", total_omzet_bersih: "20510000.00" },
      ];
      const mockDb: DwhClient = {
        ping: async () => true,
        executeQuery: async () => ({
          rows: mockRows,
          columns: ["nama_divisi", "total_omzet_bersih"],
        }),
      };
      const app = createApp(mockDb);

      const res = await app.request("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Tampilkan omzet bersih per divisi" }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.sql).toContain("SELECT d.nama_divisi");
      expect(body.sql).toContain("LIMIT 100");
      expect(body.answer).toContain("Bahan Bangunan");
      expect(body.rows).toEqual(mockRows);
      expect(fetchCalls).toEqual([
        "http://localhost:11434/v1/chat/completions",
        "http://localhost:11434/v1/chat/completions",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, val] of Object.entries(prevEnv)) {
        if (val === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = val;
        }
      }
    }
  });

  it("POST /api/chat answers meta data-availability questions directly from MDL without executing SQL", async () => {
    let executed = false;
    let llmCalled = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () => {
        llmCalled = true;
        return "SELECT * FROM information_schema.tables";
      },
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "kita punya akses data apa saja?" }),
    });

    expect(res.status).toBe(200);
    expect(executed).toBe(false);
    expect(llmCalled).toBe(false);
    const body = await res.json();
    expect(body.answer).toContain("fact_penjualan");
    expect(body.answer).toContain("dim_cabang");
    expect(body.error).toBeUndefined();
  });

  it("POST /api/chat returns friendly business fallback when SQL references unexposed table like information_schema", async () => {
    let executed = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () => "SELECT table_name FROM information_schema.tables LIMIT 10",
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Cek struktur skema database" }),
    });

    expect(res.status).toBe(200);
    expect(executed).toBe(false);
    const body = await res.json();
    expect(body.answer).toContain("di luar cakupan");
    expect(body.answer).toContain("fact_penjualan");
    expect(body.answer).not.toContain("Query rejected:");
    expect(body.error).toBeUndefined();
  });

  it("POST /api/chat handles greetings and small talk without executing SQL", async () => {
    let executed = false;
    let llmCalled = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () => {
        llmCalled = true;
        return "SELECT 1";
      },
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Halo, selamat pagi!" }),
    });

    expect(res.status).toBe(200);
    expect(executed).toBe(false);
    expect(llmCalled).toBe(false);
    const body = await res.json();
    expect(body.answer).toContain("CSAP DWH Assistant");
  });

  it("POST /api/chat answers KPI definition questions directly from MDL without executing SQL", async () => {
    let executed = false;
    let llmCalled = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () => {
        llmCalled = true;
        return "SELECT 1";
      },
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Apa itu dead stock?" }),
    });

    expect(res.status).toBe(200);
    expect(executed).toBe(false);
    expect(llmCalled).toBe(false);
    const body = await res.json();
    expect(body.answer).toContain("dead_stock");
  });

  it("POST /api/chat returns friendly fallback for out-of-domain plain text LLM responses", async () => {
    let executed = false;
    const mockDb: DwhClient = {
      ping: async () => true,
      executeQuery: async () => {
        executed = true;
        return { rows: [], columns: [] };
      },
    };
    const mockLlm: LLMProvider = {
      generateSQL: async () => "Maaf, saya tidak memiliki informasi cuaca hari ini.",
      summarizeResult: async () => "",
    };
    const app = createApp(mockDb, mockLlm);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Cuaca hari ini bagaimana?" }),
    });

    expect(res.status).toBe(200);
    expect(executed).toBe(false);
    const body = await res.json();
    expect(body.answer).toContain("di luar cakupan");
    expect(body.answer).not.toContain("Query rejected:");
  });
});
