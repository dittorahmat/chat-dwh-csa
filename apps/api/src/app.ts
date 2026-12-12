import { Hono } from "hono";
import { cors } from "hono/cors";

export interface DwhSummaryRow {
  nama_divisi: string;
  total_omzet_bersih: string;
  total_retur: string;
}

export interface DwhClient {
  ping(): Promise<boolean>;
  querySummary(question: string): Promise<DwhSummaryRow[]>;
}

export function createApp(db: DwhClient) {
  const app = new Hono();

  app.use("/api/*", cors());

  app.get("/api/health", async (c) => {
    const ok = await db.ping();
    if (!ok) {
      return c.json({ status: "error", database: "disconnected" }, 503);
    }
    return c.json({ status: "ok", database: "connected" }, 200);
  });

  app.post("/api/chat", async (c) => {
    const body = await c.req.json<{ message?: string }>().catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";

    if (!message) {
      return c.json({ error: "Message is required" }, 400);
    }

    try {
      const rows = await db.querySummary(message);
      const summaryText =
        rows.length > 0
          ? rows
              .map(
                (r) =>
                  `${r.nama_divisi}: Omzet Bersih Rp ${Number(r.total_omzet_bersih).toLocaleString("id-ID")} (Retur Rp ${Number(r.total_retur).toLocaleString("id-ID")})`
              )
              .join("\n")
          : "Tidak ada data penjualan yang ditemukan.";

      return c.json({
        reply: `Ringkasan DWH PT CSAP:\n${summaryText}`,
        data: rows,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown database error";
      return c.json({ error: "Failed to query DWH", detail }, 500);
    }
  });

  return app;
}
