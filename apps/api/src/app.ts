import { Hono } from "hono";
import { cors } from "hono/cors";
import { and, asc, desc, eq, exists, like, or } from "drizzle-orm";
import { createLLMProvider, truncateTitle, type ChatMessage, type LLMProvider } from "./llm/provider";
import {
  buildDefinitionSummary,
  buildGreetingResponse,
  isDataAvailabilityQuestion,
  isDefinitionQuestion,
  isGreetingOrSmallTalk,
  SemanticDictionary,
} from "./semantic/dictionary";
import { validateSQL } from "./sql/validator";
import type { AuthInstance } from "./auth/auth";
import type { AppDb } from "./db/app-db";
import { chatMessages, chatSessions } from "./db/schema";
import { detectChart } from "./chart/detector";
import { getProactiveInsights } from "./services/proactive-insights";
import { buildDrillDownSynthesisPrompt, executeAutoDrillDown } from "./drilldown/drilldown";

export interface QueryResult {
  rows: Record<string, unknown>[];
  columns: string[];
}

export interface DwhClient {
  ping(): Promise<boolean>;
  executeQuery(sql: string): Promise<QueryResult>;
}

export interface AppEnv {
  DATABASE_URL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  LLM_PROVIDER?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  CORS_ORIGIN?: string;
  [key: string]: string | undefined;
}

export interface AppOptions {
  auth?: AuthInstance;
  appDb?: AppDb;
  env?: AppEnv;
  semanticDictionary?: SemanticDictionary;
}

async function saveAssistantMessage(
  appDb: AppDb,
  sessionId: string,
  data: {
    content: string;
    sql?: string;
    columns?: string[];
    rows?: Record<string, unknown>[];
    chart?: unknown;
    error?: string;
  }
): Promise<void> {
  const now = new Date();
  await appDb.db.insert(chatMessages).values({
    id: crypto.randomUUID(),
    sessionId,
    role: "assistant",
    content: data.content,
    sql: data.sql,
    columnsJson: data.columns ? JSON.stringify(data.columns) : undefined,
    rowsJson: data.rows ? JSON.stringify(data.rows) : undefined,
    chartJson: data.chart ? JSON.stringify(data.chart) : null,
    error: data.error,
    createdAt: now,
  });
  await appDb.db
    .update(chatSessions)
    .set({ updatedAt: now })
    .where(eq(chatSessions.id, sessionId));
}

function parseJsonField<T>(raw: string | null): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function createApp(
  db: DwhClient,
  llm?: LLMProvider,
  options?: AppOptions
) {
  const app = new Hono<{
    Variables: { user: { id: string } | undefined; session: unknown };
  }>();
  const semanticDictionary = options?.semanticDictionary ?? new SemanticDictionary();
  const resolveLlm = () => llm ?? createLLMProvider(options?.env);

  const getAppUser = (c: { get: (key: "user") => { id: string } | undefined }) => {
    const appDb = options?.appDb;
    const currentUser = c.get("user");
    if (!appDb || !currentUser) return null;
    return { appDb, currentUser };
  };

  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin || "*",
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    })
  );

  if (options?.auth) {
    const auth = options.auth;
    app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

    const requireAuth = async (c: any, next: () => Promise<void>) => {
      const session = await auth.api.getSession({
        headers: c.req.raw.headers,
      });
      if (!session?.user) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      c.set("user", session.user);
      c.set("session", session.session);
      await next();
    };

    app.use("/api/chat", requireAuth);
    app.use("/api/sessions", requireAuth);
    app.use("/api/sessions/*", requireAuth);
    app.use("/api/insights/*", requireAuth);
  }

  app.get("/api/health", async (c) => {
    const ok = await db.ping();
    if (!ok) {
      return c.json({ status: "error", database: "disconnected" }, 503);
    }
    return c.json({ status: "ok", database: "connected" }, 200);
  });

  app.get("/api/insights/proactive", async (c) => {
    try {
      const url = new URL(c.req.url);
      const forceRefresh = url.searchParams.get("refresh") === "true";
      const activeLlm = resolveLlm();
      const result = await getProactiveInsights(db, {
        llm: activeLlm,
        forceRefresh,
      });
      return c.json(result, 200);
    } catch {
      return c.json({ insights: [], generatedAt: new Date().toISOString() }, 200);
    }
  });

  app.get("/api/sessions", async (c) => {
    const ctx = getAppUser(c);
    if (!ctx) {
      return c.json({ sessions: [] }, 200);
    }
    const { appDb, currentUser } = ctx;

    const q = c.req.query("q")?.trim() ?? "";
    const pattern = `%${q}%`;
    const whereClause =
      q.length > 0
        ? and(
            eq(chatSessions.userId, currentUser.id),
            or(
              like(chatSessions.title, pattern),
              exists(
                appDb.db
                  .select({ id: chatMessages.id })
                  .from(chatMessages)
                  .where(
                    and(
                      eq(chatMessages.sessionId, chatSessions.id),
                      like(chatMessages.content, pattern)
                    )
                  )
              )
            )
          )
        : eq(chatSessions.userId, currentUser.id);

    const sessions = await appDb.db
      .select()
      .from(chatSessions)
      .where(whereClause)
      .orderBy(desc(chatSessions.updatedAt));

    return c.json({ sessions }, 200);
  });

  app.get("/api/sessions/:id", async (c) => {
    const ctx = getAppUser(c);
    if (!ctx) {
      return c.json({ error: "Session not found" }, 404);
    }
    const { appDb, currentUser } = ctx;

    const sessionId = c.req.param("id");
    const [found] = await appDb.db
      .select()
      .from(chatSessions)
      .where(
        and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, currentUser.id))
      )
      .limit(1);

    if (!found) {
      return c.json({ error: "Session not found" }, 404);
    }

    const rows = await appDb.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, found.id))
      .orderBy(asc(chatMessages.createdAt));

    const messages = rows.map((m) => ({
      id: m.id,
      role: m.role as "user" | "assistant",
      content: m.content,
      sql: m.sql ?? undefined,
      columns: parseJsonField<string[]>(m.columnsJson),
      rows: parseJsonField<Record<string, unknown>[]>(m.rowsJson),
      chart: parseJsonField<unknown>(m.chartJson) ?? null,
      error: m.error ?? undefined,
      createdAt: m.createdAt,
    }));

    return c.json({ session: found, messages }, 200);
  });

  app.patch("/api/sessions/:id", async (c) => {
    const ctx = getAppUser(c);
    if (!ctx) {
      return c.json({ error: "Session not found" }, 404);
    }
    const { appDb, currentUser } = ctx;

    const body = await c.req
      .json<{ title?: string }>()
      .catch(() => ({} as { title?: string }));
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return c.json({ error: "Title is required" }, 400);
    }

    const sessionId = c.req.param("id");
    const [updated] = await appDb.db
      .update(chatSessions)
      .set({
        title: title.slice(0, 120),
        isManualTitle: true,
        updatedAt: new Date(),
      })
      .where(
        and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, currentUser.id))
      )
      .returning();

    if (!updated) {
      return c.json({ error: "Session not found" }, 404);
    }

    return c.json({ session: updated }, 200);
  });

  app.delete("/api/sessions/:id", async (c) => {
    const ctx = getAppUser(c);
    if (!ctx) {
      return c.json({ error: "Session not found" }, 404);
    }
    const { appDb, currentUser } = ctx;

    const sessionId = c.req.param("id");
    const [deleted] = await appDb.db
      .delete(chatSessions)
      .where(
        and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, currentUser.id))
      )
      .returning({ id: chatSessions.id });

    if (!deleted) {
      return c.json({ error: "Session not found" }, 404);
    }

    return c.json({ ok: true }, 200);
  });

  app.post("/api/chat", async (c) => {
    const body: { message?: string; history?: ChatMessage[]; sessionId?: string } =
      await c.req
        .json<{ message?: string; history?: ChatMessage[]; sessionId?: string }>()
        .catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : undefined;
    const requestedSessionId =
      typeof body?.sessionId === "string" && body.sessionId.trim()
        ? body.sessionId.trim()
        : undefined;

    if (!message) {
      return c.json({ error: "Message is required" }, 400);
    }

    const appDb = options?.appDb;
    const currentUser = c.get("user");
    let activeSessionId: string | undefined;
    let isNewSession = false;

    if (appDb && currentUser) {
      const now = new Date();
      if (requestedSessionId) {
        const [existing] = await appDb.db
          .select({ id: chatSessions.id })
          .from(chatSessions)
          .where(
            and(
              eq(chatSessions.id, requestedSessionId),
              eq(chatSessions.userId, currentUser.id)
            )
          )
          .limit(1);

        if (!existing) {
          return c.json({ error: "Session not found" }, 404);
        }
        activeSessionId = existing.id;
      } else {
        activeSessionId = crypto.randomUUID();
        isNewSession = true;
        await appDb.db.insert(chatSessions).values({
          id: activeSessionId,
          userId: currentUser.id,
          title: truncateTitle(message),
          isManualTitle: false,
          createdAt: now,
          updatedAt: now,
        });
      }

      await appDb.db.insert(chatMessages).values({
        id: crypto.randomUUID(),
        sessionId: activeSessionId,
        role: "user",
        content: message,
        createdAt: now,
      });
    }

    try {
      const activeLlm = resolveLlm();
      if (isNewSession && appDb && activeSessionId && activeLlm.generateTitle) {
        const targetSessionId = activeSessionId;
        const targetDb = appDb;
        void activeLlm
          .generateTitle(message)
          .then(async (generated) => {
            const cleaned = generated.trim().slice(0, 60);
            if (!cleaned) return;
            await targetDb.db
              .update(chatSessions)
              .set({ title: cleaned })
              .where(
                and(
                  eq(chatSessions.id, targetSessionId),
                  eq(chatSessions.isManualTitle, false)
                )
              );
          })
          .catch(() => {
            // Keep truncated first-message fallback on auto-naming failure
          });
      }
      const respondAndPersist = async (answer: string) => {
        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, { content: answer });
        }
        return c.json({
          answer,
          ...(activeSessionId ? { sessionId: activeSessionId } : {}),
        });
      };

      if (isGreetingOrSmallTalk(message)) {
        return respondAndPersist(buildGreetingResponse());
      }

      if (isDefinitionQuestion(message)) {
        const definitionAnswer = buildDefinitionSummary(message, semanticDictionary);
        if (definitionAnswer) {
          return respondAndPersist(definitionAnswer);
        }
      }

      if (isDataAvailabilityQuestion(message)) {
        return respondAndPersist(semanticDictionary.buildDataAvailabilitySummary());
      }

      const systemPrompt = semanticDictionary.buildSystemPrompt();
      const rawSql = await activeLlm.generateSQL(message, systemPrompt, history);

      const validation = validateSQL(rawSql, semanticDictionary.getRegistry());
      if (!validation.valid || !validation.sql) {
        const errMsg = validation.error ?? "Generated SQL is not allowed";
        const isSemanticExposureRejection =
          validation.reason === "unexposed_table" || validation.reason === "hidden_column";
        const hasForbiddenWriteKeyword =
          /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE)\b/i.test(rawSql);
        const isOutOfDomainNonSql =
          !hasForbiddenWriteKeyword &&
          (validation.reason === "non_select" || validation.reason === "empty");

        if (isSemanticExposureRejection || isOutOfDomainNonSql) {
          const fallbackAnswer = [
            "Maaf, pertanyaan Anda berada di luar cakupan data Data Warehouse (DWH) CSAP atau tidak dapat dijawab dengan data yang tersedia saat ini.",
            "",
            semanticDictionary.buildDataAvailabilitySummary(),
          ].join("\n");

          return respondAndPersist(fallbackAnswer);
        }

        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, {
            content: errMsg,
            error: errMsg,
          });
        }
        return c.json(
          { error: errMsg, ...(activeSessionId ? { sessionId: activeSessionId } : {}) },
          400
        );
      }

      const { rows, columns } = await db.executeQuery(validation.sql);
      const drillDown = await executeAutoDrillDown({
        message,
        primarySql: validation.sql,
        systemPrompt,
        history,
        llm: activeLlm,
        semanticDictionary,
        executeQuery: (sql) => db.executeQuery(sql),
      });
      const synthesisPrompt = buildDrillDownSynthesisPrompt(message, drillDown.breakdowns);
      const answer = await activeLlm.summarizeResult(synthesisPrompt, validation.sql, rows);
      const chart = detectChart(columns, rows, message);

      if (appDb && activeSessionId) {
        await saveAssistantMessage(appDb, activeSessionId, {
          content: answer,
          sql: validation.sql,
          columns,
          rows,
          chart,
        });
      }

      return c.json({
        ...(activeSessionId ? { sessionId: activeSessionId } : {}),
        answer,
        sql: validation.sql,
        rows,
        columns,
        chart,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      if (appDb && activeSessionId) {
        await saveAssistantMessage(appDb, activeSessionId, {
          content: "Failed to process DWH query",
          error: detail,
        });
      }
      return c.json(
        {
          error: "Failed to process DWH query",
          detail,
          ...(activeSessionId ? { sessionId: activeSessionId } : {}),
        },
        500
      );
    }
  });

  return app;
}
