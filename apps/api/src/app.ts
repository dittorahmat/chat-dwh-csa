import { Hono, type Context, type MiddlewareHandler } from "hono";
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
import type { AuthInstance } from "./auth/auth";
import type { AppDb } from "./db/app-db";
import { chatMessages, chatSessions, dwhConnectionSettings, savedDashboards } from "./db/schema";
import { getProactiveInsights } from "./services/proactive-insights";
import { executeDashboardWidgets } from "./dashboard/executor";
import type { DashboardSpec, SlicerState, WidgetSpec } from "./dashboard/types";
import { registerMdlStudioRoutes } from "./routes/mdl-studio";
import { registerDocumentsRoutes } from "./routes/documents";
import { getCachedMdlRegistry } from "./semantic/mdl-store";
import { getDialectAdapter } from "./settings/dialect-adapters";
import { runChatRouterFlow } from "./flow/chat-router-flow";
import { listUserDocuments, retrieveUserChunks } from "./rag/documents";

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
type AppVariables = { user: { id: string } | undefined; session: unknown };

  const app = new Hono<{
    Variables: AppVariables;
  }>();
  const semanticDictionary = options?.semanticDictionary ?? new SemanticDictionary();
  const getActiveRegistry = async () =>
    options?.appDb ? getCachedMdlRegistry(options.appDb) : semanticDictionary.getRegistry();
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

  let requireAuthMiddleware: MiddlewareHandler = async (_c, next) => {
    await next();
  };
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
    requireAuthMiddleware = requireAuth;

    app.use("/api/chat", requireAuth);
    app.use("/api/sessions", requireAuth);
    app.use("/api/sessions/*", requireAuth);
    app.use("/api/insights/*", requireAuth);
    app.use("/api/dashboards", requireAuth);
    app.use("/api/dashboards/*", requireAuth);
    app.use("/api/dashboard/*", requireAuth);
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

  function formatDashboard(row: typeof savedDashboards.$inferSelect) {
    return {
      id: row.id,
      userId: row.userId,
      title: row.title,
      widgets: parseJsonField<unknown[]>(row.widgetsJson) ?? [],
      slicers: parseJsonField<unknown[]>(row.slicersJson) ?? [],
      sourceSessionId: row.sourceSessionId ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  const requireAppUser = (c: Context<{ Variables: AppVariables }>) => {
    const ctx = getAppUser(c);
    if (!ctx) {
      return { error: c.json({ error: "Unauthorized" }, 401) } as const;
    }
    return { ctx } as const;
  };

  const findOwnedDashboard = async (
    appDb: NonNullable<ReturnType<typeof getAppUser>>["appDb"],
    dashboardId: string,
    userId: string
  ) => {
    const [found] = await appDb.db
      .select()
      .from(savedDashboards)
      .where(
        and(
          eq(savedDashboards.id, dashboardId),
          eq(savedDashboards.userId, userId)
        )
      )
      .limit(1);
    return found ?? null;
  };

  app.get("/api/dashboards", async (c) => {
    const auth = requireAppUser(c);
    if ("error" in auth) return auth.error;
    const { appDb, currentUser } = auth.ctx;

    try {
      const rows = await appDb.db
        .select()
        .from(savedDashboards)
        .where(eq(savedDashboards.userId, currentUser.id))
        .orderBy(desc(savedDashboards.updatedAt));

      return c.json({ dashboards: rows.map(formatDashboard) }, 200);
    } catch {
      return c.json({ error: "Gagal memuat daftar dashboard." }, 500);
    }
  });

  app.post("/api/dashboards", async (c) => {
    const auth = requireAppUser(c);
    if ("error" in auth) return auth.error;
    const { appDb, currentUser } = auth.ctx;

    const body = await c.req
      .json<{
        title?: string;
        widgets?: unknown[];
        slicers?: unknown[];
        sourceSessionId?: string | null;
      }>()
      .catch(() => ({} as Record<string, unknown>));

    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return c.json({ error: "Title is required" }, 400);
    }

    const widgets = Array.isArray(body?.widgets) ? body.widgets : [];
    const slicers = Array.isArray(body?.slicers) ? body.slicers : [];
    const sourceSessionId =
      typeof body?.sourceSessionId === "string" && body.sourceSessionId.trim()
        ? body.sourceSessionId.trim()
        : null;

    const now = new Date();
    const [created] = await appDb.db
      .insert(savedDashboards)
      .values({
        id: crypto.randomUUID(),
        userId: currentUser.id,
        title: title.slice(0, 120),
        widgetsJson: JSON.stringify(widgets),
        slicersJson: JSON.stringify(slicers),
        sourceSessionId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return c.json({ dashboard: formatDashboard(created) }, 201);
  });

  app.get("/api/dashboards/:id", async (c) => {
    const auth = requireAppUser(c);
    if ("error" in auth) return auth.error;
    const { appDb, currentUser } = auth.ctx;

    const found = await findOwnedDashboard(appDb, c.req.param("id"), currentUser.id);
    if (!found) {
      return c.json({ error: "Dashboard not found" }, 404);
    }

    return c.json({ dashboard: formatDashboard(found) }, 200);
  });

  app.patch("/api/dashboards/:id", async (c) => {
    const auth = requireAppUser(c);
    if ("error" in auth) return auth.error;
    const { appDb, currentUser } = auth.ctx;

    const body = await c.req
      .json<{
        title?: string;
        widgets?: unknown[];
        slicers?: unknown[];
      }>()
      .catch(() => ({} as Record<string, unknown>));

    const updates: Partial<typeof savedDashboards.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body?.title !== undefined) {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        return c.json({ error: "Title is required" }, 400);
      }
      updates.title = title.slice(0, 120);
    }

    if (body?.widgets !== undefined) {
      if (!Array.isArray(body.widgets)) {
        return c.json({ error: "widgets must be an array" }, 400);
      }
      updates.widgetsJson = JSON.stringify(body.widgets);
    }

    if (body?.slicers !== undefined) {
      if (!Array.isArray(body.slicers)) {
        return c.json({ error: "slicers must be an array" }, 400);
      }
      updates.slicersJson = JSON.stringify(body.slicers);
    }

    const dashboardId = c.req.param("id");
    const [updated] = await appDb.db
      .update(savedDashboards)
      .set(updates)
      .where(
        and(
          eq(savedDashboards.id, dashboardId),
          eq(savedDashboards.userId, currentUser.id)
        )
      )
      .returning();

    if (!updated) {
      return c.json({ error: "Dashboard not found" }, 404);
    }

    return c.json({ dashboard: formatDashboard(updated) }, 200);
  });

  app.delete("/api/dashboards/:id", async (c) => {
    const auth = requireAppUser(c);
    if ("error" in auth) return auth.error;
    const { appDb, currentUser } = auth.ctx;

    const dashboardId = c.req.param("id");
    const [deleted] = await appDb.db
      .delete(savedDashboards)
      .where(
        and(
          eq(savedDashboards.id, dashboardId),
          eq(savedDashboards.userId, currentUser.id)
        )
      )
      .returning({ id: savedDashboards.id });

    if (!deleted) {
      return c.json({ error: "Dashboard not found" }, 404);
    }

    return c.json({ ok: true }, 200);
  });

  app.post("/api/chat", async (c) => {
    const body: {
      message?: string;
      history?: ChatMessage[];
      sessionId?: string;
      currentDashboard?: DashboardSpec;
      mode?: "chat" | "dashboard";
    } = await c.req
      .json<{
        message?: string;
        history?: ChatMessage[];
        sessionId?: string;
        currentDashboard?: DashboardSpec;
        mode?: "chat" | "dashboard";
      }>()
      .catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : undefined;
    const requestedSessionId =
      typeof body?.sessionId === "string" && body.sessionId.trim()
        ? body.sessionId.trim()
        : undefined;
    const currentDashboard =
      body?.currentDashboard && typeof body.currentDashboard === "object"
        ? body.currentDashboard
        : undefined;
    const requestsDashboardOrChart =
      /\b(dashboard|dasbor|grafik|chart|diagram|visualisasi|visualise|visualize|plot|kpi card)\b/i.test(
        message
      );
    const isDashboardMode =
      requestsDashboardOrChart && (Boolean(currentDashboard) || body?.mode === "dashboard");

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
      const respondAndPersist = async (
        answer: string,
        extra?: Record<string, unknown>
      ) => {
        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, { content: answer });
        }
        return c.json({
          answer,
          ...(activeSessionId ? { sessionId: activeSessionId } : {}),
          ...extra,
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

      let dialectHint = getDialectAdapter("postgres").sqlPromptHint;
      if (options?.appDb) {
        const connRows = await options.appDb.db
          .select({ dialect: dwhConnectionSettings.dialect })
          .from(dwhConnectionSettings)
          .where(eq(dwhConnectionSettings.id, "active"));
        if (connRows[0]?.dialect) {
          dialectHint = getDialectAdapter(connRows[0].dialect).sqlPromptHint;
        }
      }
      const systemPrompt = `${semanticDictionary.buildSystemPrompt()}\n\n${dialectHint}`;

      if (isDashboardMode && activeLlm.generateDashboard) {
        try {
          const rawDashboard = await activeLlm.generateDashboard(
            message,
            systemPrompt,
            history,
            currentDashboard
          );
          const executedWidgets = await executeDashboardWidgets(
            rawDashboard.widgets,
            db,
            await getActiveRegistry(),
            rawDashboard.slicer
          );
          const dashboard: DashboardSpec = {
            ...rawDashboard,
            widgets: executedWidgets,
          };
          const answer = dashboard.summary ?? `Dashboard "${dashboard.title}" berhasil dibuat.`;
          return respondAndPersist(answer, { dashboard });
        } catch (err) {
          console.warn("Dashboard generation failed, falling back to single-SQL chat:", err);
        }
      }

      const userDocs =
        appDb && currentUser ? await listUserDocuments(appDb, currentUser.id) : [];
      const routerOutcome = await runChatRouterFlow({
        llm: activeLlm,
        message,
        documentTitles: userDocs.map((d) => d.title),
        retrieveChunks: (query) =>
          appDb && currentUser
            ? retrieveUserChunks(appDb, currentUser.id, query, 5)
            : Promise.resolve([]),
        dwhDeps: {
          llm: activeLlm,
          executeQuery: (sql) => db.executeQuery(sql),
          registry: await getActiveRegistry(),
          semanticDictionary,
          systemPrompt,
          history: history ?? [],
          message,
        },
      });

      if (routerOutcome.route === "pdf") {
        return respondAndPersist(routerOutcome.answer, {
          route: "pdf",
          sources: routerOutcome.sources,
        });
      }

      if (routerOutcome.route === "hybrid") {
        const dwhOk = routerOutcome.dwhOutcome.status === "ok" ? routerOutcome.dwhOutcome : null;
        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, {
            content: routerOutcome.answer,
            sql: dwhOk?.sql,
            columns: dwhOk?.columns,
            rows: dwhOk?.rows,
            chart: dwhOk?.chart,
          });
        }
        return c.json({
          ...(activeSessionId ? { sessionId: activeSessionId } : {}),
          route: "hybrid",
          answer: routerOutcome.answer,
          sources: routerOutcome.sources,
          ...(dwhOk
            ? {
                sql: dwhOk.sql,
                rows: dwhOk.rows,
                columns: dwhOk.columns,
                chart: dwhOk.chart,
              }
            : {}),
        });
      }

      const flowOutcome = routerOutcome.dwhOutcome;

      if (flowOutcome.status === "out_of_domain") {
        const fallbackAnswer = [
          "Maaf, pertanyaan Anda berada di luar cakupan data Data Warehouse (DWH) CSAP atau tidak dapat dijawab dengan data yang tersedia saat ini.",
          "",
          semanticDictionary.buildDataAvailabilitySummary(),
        ].join("\n");

        return respondAndPersist(fallbackAnswer);
      }

      if (flowOutcome.status === "validation_error") {
        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, {
            content: flowOutcome.error,
            error: flowOutcome.error,
          });
        }
        return c.json(
          { error: flowOutcome.error, ...(activeSessionId ? { sessionId: activeSessionId } : {}) },
          400
        );
      }

      if (flowOutcome.status === "execution_error") {
        if (appDb && activeSessionId) {
          await saveAssistantMessage(appDb, activeSessionId, {
            content: "Failed to process DWH query",
            error: flowOutcome.error,
          });
        }
        return c.json(
          {
            error: "Failed to process DWH query",
            detail: flowOutcome.error,
            ...(activeSessionId ? { sessionId: activeSessionId } : {}),
          },
          500
        );
      }

      if (appDb && activeSessionId) {
        await saveAssistantMessage(appDb, activeSessionId, {
          content: flowOutcome.answer,
          sql: flowOutcome.sql,
          columns: flowOutcome.columns,
          rows: flowOutcome.rows,
          chart: flowOutcome.chart,
        });
      }

      return c.json({
        ...(activeSessionId ? { sessionId: activeSessionId } : {}),
        answer: flowOutcome.answer,
        sql: flowOutcome.sql,
        rows: flowOutcome.rows,
        columns: flowOutcome.columns,
        chart: flowOutcome.chart,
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

  app.post("/api/dashboard/query", async (c) => {
    const body = await c.req
      .json<{
        widgets?: WidgetSpec[];
        dashboard?: DashboardSpec;
        slicer?: SlicerState;
      }>()
      .catch(() => ({} as { widgets?: WidgetSpec[]; dashboard?: DashboardSpec; slicer?: SlicerState }));

    const widgets = Array.isArray(body?.widgets)
      ? body.widgets
      : Array.isArray(body?.dashboard?.widgets)
        ? body.dashboard.widgets
        : null;

    if (!widgets || widgets.length === 0) {
      return c.json({ error: "Widgets array is required" }, 400);
    }

    const executedWidgets = await executeDashboardWidgets(
      widgets,
      db,
      await getActiveRegistry(),
      body?.slicer
    );

    return c.json({
      widgets: executedWidgets,
      ...(body?.slicer ? { slicer: body.slicer } : {}),
    });
  });

  registerMdlStudioRoutes(app, {
    requireAuth: requireAuthMiddleware,
    getAppDb: () => options?.appDb,
    dwhClient: db,
    resolveLlm,
    getEncryptionKey: () =>
      options?.env?.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENCRYPTION_KEY ?? "dev-local-key",
  });

  registerDocumentsRoutes(app, {
    requireAuth: requireAuthMiddleware,
    getAppDb: () => options?.appDb,
  });

  return app;
}
