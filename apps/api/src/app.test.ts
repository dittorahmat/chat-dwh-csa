import { describe, expect, it } from "bun:test";
import { createApp, type DwhClient } from "./app";

describe("CSAP DWH API", () => {
  it("GET /api/health returns 200 and ok when database is reachable", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      querySummary: async () => [],
    };
    const app = createApp(mockDb);

    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: "ok", database: "connected" });
  });

  it("GET /api/health returns 503 when database is unreachable", async () => {
    const mockDb: DwhClient = {
      ping: async () => false,
      querySummary: async () => [],
    };
    const app = createApp(mockDb);

    const res = await app.request("/api/health");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ status: "error", database: "disconnected" });
  });

  it("POST /api/chat returns 400 when message is missing or empty", async () => {
    const mockDb: DwhClient = {
      ping: async () => true,
      querySummary: async () => [],
    };
    const app = createApp(mockDb);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "   " }),
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/chat queries DWH and returns structured response", async () => {
    const mockRows = [
      { nama_divisi: "Bahan Bangunan", total_omzet_bersih: "20510000.00", total_retur: "340000.00" },
    ];
    const mockDb: DwhClient = {
      ping: async () => true,
      querySummary: async () => mockRows,
    };
    const app = createApp(mockDb);

    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Tampilkan ringkasan omzet bersih per divisi" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reply).toContain("Bahan Bangunan");
    expect(body.data).toEqual(mockRows);
  });
});
