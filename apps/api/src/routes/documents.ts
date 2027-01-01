import type { Hono, MiddlewareHandler } from "hono";
import type { AppDb } from "../db/app-db";
import {
  createUserDocument,
  deleteUserDocument,
  listUserDocuments,
} from "../rag/documents";

interface DocumentsRouteDeps {
  requireAuth: MiddlewareHandler;
  getAppDb: () => AppDb | undefined;
}

export function registerDocumentsRoutes(
  app: Hono<{ Variables: { user: { id: string } | undefined; session: unknown } }>,
  deps: DocumentsRouteDeps,
): void {
  app.use("/api/documents", deps.requireAuth);
  app.use("/api/documents/*", deps.requireAuth);

  app.get("/api/documents", async (c) => {
    const appDb = deps.getAppDb();
    const user = c.get("user");
    if (!appDb || !user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const documents = await listUserDocuments(appDb, user.id);
    return c.json({ documents }, 200);
  });

  app.post("/api/documents", async (c) => {
    const appDb = deps.getAppDb();
    const user = c.get("user");
    if (!appDb || !user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const body = await c.req
      .json<{ title?: string; filename?: string; text?: string }>()
      .catch(() => ({} as { title?: string; filename?: string; text?: string }));

    const filename = typeof body.filename === "string" ? body.filename.trim() : "";
    const title =
      typeof body.title === "string" && body.title.trim().length > 0
        ? body.title.trim()
        : filename.replace(/\.pdf$/i, "") || "Dokumen PDF";
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!filename || !text) {
      return c.json({ error: "filename and extracted text are required" }, 400);
    }

    const document = await createUserDocument(appDb, user.id, {
      title,
      filename,
      text,
    });
    return c.json({ document }, 201);
  });

  app.delete("/api/documents/:id", async (c) => {
    const appDb = deps.getAppDb();
    const user = c.get("user");
    if (!appDb || !user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const id = c.req.param("id");
    const deleted = await deleteUserDocument(appDb, user.id, id);
    if (!deleted) {
      return c.json({ error: "Document not found" }, 404);
    }

    return c.json({ ok: true }, 200);
  });
}
