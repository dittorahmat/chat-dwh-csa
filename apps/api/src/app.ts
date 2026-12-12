import { Hono } from "hono";
import { cors } from "hono/cors";
import { createLLMProvider, type ChatMessage, type LLMProvider } from "./llm/provider";
import { SemanticDictionary } from "./semantic/dictionary";
import { validateSQL } from "./sql/validator";
import { detectChart } from "./chart/detector";

export interface QueryResult {
  rows: Record<string, unknown>[];
  columns: string[];
}

export interface DwhClient {
  ping(): Promise<boolean>;
  executeQuery(sql: string): Promise<QueryResult>;
}

export function createApp(db: DwhClient, llm?: LLMProvider) {
  const app = new Hono();
  const semanticDictionary = new SemanticDictionary();
  const resolveLlm = () => llm ?? createLLMProvider();

  app.use("/api/*", cors());

  app.get("/api/health", async (c) => {
    const ok = await db.ping();
    if (!ok) {
      return c.json({ status: "error", database: "disconnected" }, 503);
    }
    return c.json({ status: "ok", database: "connected" }, 200);
  });

  app.post("/api/chat", async (c) => {
    const body = await c.req
      .json<{ message?: string; history?: ChatMessage[] }>()
      .catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : undefined;

    if (!message) {
      return c.json({ error: "Message is required" }, 400);
    }

    try {
      const activeLlm = resolveLlm();
      const systemPrompt = semanticDictionary.buildSystemPrompt();
      const rawSql = await activeLlm.generateSQL(message, systemPrompt, history);

      const validation = validateSQL(rawSql, semanticDictionary.getRegistry());
      if (!validation.valid || !validation.sql) {
        return c.json(
          { error: validation.error ?? "Generated SQL is not allowed" },
          400
        );
      }

      const { rows, columns } = await db.executeQuery(validation.sql);
      const answer = await activeLlm.summarizeResult(message, validation.sql, rows);
      const chart = detectChart(columns, rows, message);

      return c.json({
        answer,
        sql: validation.sql,
        rows,
        columns,
        chart,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      return c.json({ error: "Failed to process DWH query", detail }, 500);
    }
  });

  return app;
}
