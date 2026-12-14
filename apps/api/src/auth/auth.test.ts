import { describe, expect, it } from "bun:test";
import { createApp, type DwhClient } from "../app";
import type { LLMProvider } from "../llm/provider";
import { createAppDb } from "../db/app-db";
import { createAuth, seedAdminUser } from "./auth";
import { user } from "../db/schema";

const mockDwh: DwhClient = {
  async ping() {
    return true;
  },
  async executeQuery() {
    return { rows: [{ total: 42 }], columns: ["total"] };
  },
};

const mockLlm: LLMProvider = {
  async generateSQL() {
    return "SELECT 42 AS total";
  },
  async summarizeResult() {
    return "Total adalah 42.";
  },
};

describe("SQLite App DB + better-auth + admin seed", () => {
  it("creates SQLite tables and seeds 1 admin user idempotently", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);

    await seedAdminUser(auth, appDb);
    await seedAdminUser(auth, appDb);

    const users = await appDb.db.select().from(user);
    expect(users).toHaveLength(1);
    expect(users[0]?.email).toBe("admin@csap.local");
    expect(users[0]?.name).toBe("Admin");

    appDb.sqlite?.close();
  });

  it("returns 401 for /api/chat and /api/sessions when unauthenticated", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);

    const app = createApp(mockDwh, mockLlm, { auth });

    const chatRes = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Berapa total?" }),
    });
    expect(chatRes.status).toBe(401);

    const sessionsRes = await app.request("/api/sessions");
    expect(sessionsRes.status).toBe(401);

    appDb.sqlite?.close();
  });

  it("allows /api/chat and /api/sessions after admin sign-in and blocks after sign-out", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);

    const app = createApp(mockDwh, mockLlm, { auth });

    // Sign in as seeded admin
    const signInRes = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "admin@csap.local",
        password: "admin123",
      }),
    });
    expect(signInRes.status).toBe(200);

    const setCookie = signInRes.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    const cookieHeader = setCookie!.split(";")[0]!;

    // Authenticated /api/chat succeeds
    const chatRes = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
      },
      body: JSON.stringify({ message: "Berapa total?" }),
    });
    expect(chatRes.status).toBe(200);
    const chatBody = await chatRes.json();
    expect(chatBody.answer).toBe("Total adalah 42.");

    // Authenticated /api/sessions succeeds
    const sessionsRes = await app.request("/api/sessions", {
      headers: { Cookie: cookieHeader },
    });
    expect(sessionsRes.status).toBe(200);

    // Sign out
    const signOutRes = await app.request("/api/auth/sign-out", {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    expect(signOutRes.status).toBe(200);

    // After sign-out, /api/sessions is 401 again
    const afterSignOutRes = await app.request("/api/sessions", {
      headers: { Cookie: cookieHeader },
    });
    expect(afterSignOutRes.status).toBe(401);

    appDb.sqlite?.close();
  });
});
