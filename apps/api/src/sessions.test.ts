import { describe, expect, it } from "bun:test";
import { createApp, type DwhClient } from "./app";
import { createAuth, seedAdminUser } from "./auth/auth";
import { createAppDb } from "./db/app-db";
import type { LLMProvider } from "./llm/provider";

function createMockDwh(): DwhClient {
  return {
    ping: async () => true,
    executeQuery: async () => ({
      columns: ["cabang", "omzet"],
      rows: [
        { cabang: "Jakarta", omzet: 1500000 },
        { cabang: "Bandung", omzet: 900000 },
      ],
    }),
  };
}

function createMockLlm(): LLMProvider {
  return {
    generateSQL: async () => "SELECT 1 AS cabang, 1500000 AS omzet",
    summarizeResult: async (_q, _sql, rows) =>
      `Ditemukan ${rows.length} cabang.`,
  };
}

async function signInAs(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string
): Promise<string> {
  const res = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie");
  expect(cookie).toBeTruthy();
  return cookie!;
}

async function signUpUser(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string,
  name: string
): Promise<string> {
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, name }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie");
  expect(cookie).toBeTruthy();
  return cookie!;
}

describe("Chat session persistence & isolation", () => {
  it("lazily creates a session on POST /api/chat, appends messages, and lists/loads them", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");

    // 1. First message without sessionId creates a new session
    const chatRes1 = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: adminCookie,
      },
      body: JSON.stringify({
        message: "Tampilkan omzet per cabang bulan ini",
      }),
    });
    expect(chatRes1.status).toBe(200);
    const chatData1 = (await chatRes1.json()) as {
      sessionId: string;
      answer: string;
      sql: string;
      columns: string[];
      rows: Record<string, unknown>[];
      chart: unknown;
    };
    expect(chatData1.sessionId).toBeTruthy();
    expect(chatData1.answer).toBe("Ditemukan 2 cabang.");
    expect(chatData1.columns).toEqual(["cabang", "omzet"]);
    expect(chatData1.rows).toHaveLength(2);
    expect(chatData1.chart).toBeTruthy();

    // 2. Follow-up message with sessionId appends to the same session
    const chatRes2 = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: adminCookie,
      },
      body: JSON.stringify({
        sessionId: chatData1.sessionId,
        message: "Urutkan dari yang terbesar",
      }),
    });
    expect(chatRes2.status).toBe(200);
    const chatData2 = (await chatRes2.json()) as { sessionId: string };
    expect(chatData2.sessionId).toBe(chatData1.sessionId);

    // 3. GET /api/sessions lists the session
    const listRes = await app.request("/api/sessions", {
      headers: { cookie: adminCookie },
    });
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      sessions: Array<{ id: string; title: string }>;
    };
    expect(listData.sessions).toHaveLength(1);
    expect(listData.sessions[0]!.id).toBe(chatData1.sessionId);
    expect(listData.sessions[0]!.title).toBe(
      "Tampilkan omzet per cabang bulan ini"
    );

    // 4. GET /api/sessions/:id returns session + 4 messages (2 user + 2 assistant)
    const detailRes = await app.request(
      `/api/sessions/${chatData1.sessionId}`,
      {
        headers: { cookie: adminCookie },
      }
    );
    expect(detailRes.status).toBe(200);
    const detailData = (await detailRes.json()) as {
      session: { id: string; title: string };
      messages: Array<{
        role: string;
        content: string;
        sql?: string;
        columns?: string[];
        rows?: Record<string, unknown>[];
        chart?: unknown;
      }>;
    };
    expect(detailData.session.id).toBe(chatData1.sessionId);
    expect(detailData.messages).toHaveLength(4);
    expect(detailData.messages[0]!.role).toBe("user");
    expect(detailData.messages[0]!.content).toBe(
      "Tampilkan omzet per cabang bulan ini"
    );
    expect(detailData.messages[1]!.role).toBe("assistant");
    expect(detailData.messages[1]!.sql).toContain("SELECT 1 AS cabang");
    expect(detailData.messages[1]!.columns).toEqual(["cabang", "omzet"]);
    expect(detailData.messages[1]!.rows).toHaveLength(2);
    expect(detailData.messages[1]!.chart).toBeTruthy();
  });

  it("isolates sessions per user (returns 404 for another user's session)", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");
    const otherCookie = await signUpUser(
      app,
      "analyst@csap.local",
      "Analyst123!",
      "Analyst"
    );

    const chatRes = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: adminCookie,
      },
      body: JSON.stringify({ message: "Omzet admin" }),
    });
    expect(chatRes.status).toBe(200);
    const { sessionId } = (await chatRes.json()) as { sessionId: string };

    // Other user's GET /api/sessions should be empty
    const otherListRes = await app.request("/api/sessions", {
      headers: { cookie: otherCookie },
    });
    expect(otherListRes.status).toBe(200);
    const otherList = (await otherListRes.json()) as { sessions: unknown[] };
    expect(otherList.sessions).toHaveLength(0);

    // Other user's GET /api/sessions/:id should return 404
    const otherDetailRes = await app.request(`/api/sessions/${sessionId}`, {
      headers: { cookie: otherCookie },
    });
    expect(otherDetailRes.status).toBe(404);

    // Other user's POST /api/chat with admin's sessionId should return 404
    const otherChatRes = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: otherCookie,
      },
      body: JSON.stringify({ sessionId, message: "Hijack" }),
    });
    expect(otherChatRes.status).toBe(404);
  });

  it("PATCH /api/sessions/:id renames title and sets isManualTitle, isolated per user", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { appDb, auth });

    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");
    const otherCookie = await signUpUser(app, "other@csap.co.id", "Password123!", "Other");

    const chatRes = await app.request("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: adminCookie,
      },
      body: JSON.stringify({ message: "Omzet per cabang bulan ini" }),
    });
    const { sessionId } = (await chatRes.json()) as { sessionId: string };

    // Empty title -> 400
    const badRes = await app.request(`/api/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ title: "   " }),
    });
    expect(badRes.status).toBe(400);

    // Other user -> 404
    const otherRes = await app.request(`/api/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: otherCookie },
      body: JSON.stringify({ title: "Stolen" }),
    });
    expect(otherRes.status).toBe(404);

    // Owner -> 200
    const patchRes = await app.request(`/api/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ title: "Laporan Omzet Cabang" }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      session: { title: string; isManualTitle: boolean };
    };
    expect(patched.session.title).toBe("Laporan Omzet Cabang");
    expect(patched.session.isManualTitle).toBe(true);
  });

  it("DELETE /api/sessions/:id hard deletes session and cascades messages, isolated per user", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { appDb, auth });

    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");
    const otherCookie = await signUpUser(app, "other@csap.co.id", "Password123!", "Other");

    const chatRes = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ message: "Hapus sesi ini" }),
    });
    const { sessionId } = (await chatRes.json()) as { sessionId: string };

    // Other user cannot delete
    const otherDelRes = await app.request(`/api/sessions/${sessionId}`, {
      method: "DELETE",
      headers: { cookie: otherCookie },
    });
    expect(otherDelRes.status).toBe(404);

    // Owner deletes
    const delRes = await app.request(`/api/sessions/${sessionId}`, {
      method: "DELETE",
      headers: { cookie: adminCookie },
    });
    expect(delRes.status).toBe(200);

    // Subsequent GET returns 404 and list is empty
    const getRes = await app.request(`/api/sessions/${sessionId}`, {
      headers: { cookie: adminCookie },
    });
    expect(getRes.status).toBe(404);

    const listRes = await app.request("/api/sessions", {
      headers: { cookie: adminCookie },
    });
    const listData = (await listRes.json()) as { sessions: unknown[] };
    expect(listData.sessions).toHaveLength(0);
  });

  it("async auto-naming updates title when isManualTitle is false, and does not overwrite manual rename", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);

    let resolveTitle!: (value: string) => void;
    const llmWithAutoTitle: LLMProvider = {
      ...createMockLlm(),
      generateTitle: () =>
        new Promise<string>((resolve) => {
          resolveTitle = resolve;
        }),
    };

    const app = createApp(createMockDwh(), llmWithAutoTitle, { appDb, auth });
    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");

    // Case 1: Auto-naming updates title
    const res1 = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ message: "Berapa total omzet cabang Jakarta?" }),
    });
    const { sessionId: s1 } = (await res1.json()) as { sessionId: string };

    resolveTitle("Omzet Cabang Jakarta");
    await new Promise((r) => setTimeout(r, 20));

    const detail1 = await app.request(`/api/sessions/${s1}`, {
      headers: { cookie: adminCookie },
    });
    const data1 = (await detail1.json()) as { session: { title: string } };
    expect(data1.session.title).toBe("Omzet Cabang Jakarta");

    // Case 2: Manual rename before auto-naming resolves is NOT overwritten
    const res2 = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ message: "Analisis margin produk" }),
    });
    const { sessionId: s2 } = (await res2.json()) as { sessionId: string };

    await app.request(`/api/sessions/${s2}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ title: "Judul Manual Saya" }),
    });

    resolveTitle("Judul Otomatis LLM");
    await new Promise((r) => setTimeout(r, 20));

    const detail2 = await app.request(`/api/sessions/${s2}`, {
      headers: { cookie: adminCookie },
    });
    const data2 = (await detail2.json()) as { session: { title: string } };
    expect(data2.session.title).toBe("Judul Manual Saya");
  });

  it("filters sessions by title and message content via GET /api/sessions?q=...", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    const adminCookie = await signInAs(app, "admin@csap.local", "admin123");
    const otherCookie = await signUpUser(
      app,
      "other@csap.local",
      "otherpass123",
      "Other User"
    );

    // Session 1: title matches "omzet", follow-up message contains "Surabaya"
    const res1 = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ message: "Laporan omzet nasional" }),
    });
    const { sessionId: session1Id } = (await res1.json()) as { sessionId: string };

    await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        sessionId: session1Id,
        message: "Filter khusus cabang Surabaya",
      }),
    });

    // Session 2: unrelated title and message
    await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ message: "Daftar produk terlaris" }),
    });

    // Other user's session also mentions "Surabaya"
    await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: otherCookie },
      body: JSON.stringify({ message: "Stok gudang Surabaya" }),
    });

    // Search by title
    const byTitleRes = await app.request("/api/sessions?q=omzet", {
      headers: { cookie: adminCookie },
    });
    expect(byTitleRes.status).toBe(200);
    const byTitle = (await byTitleRes.json()) as {
      sessions: { id: string; title: string }[];
    };
    expect(byTitle.sessions).toHaveLength(1);
    expect(byTitle.sessions[0].id).toBe(session1Id);

    // Search by follow-up message content (also respects per-user isolation)
    const byMsgRes = await app.request("/api/sessions?q=Surabaya", {
      headers: { cookie: adminCookie },
    });
    expect(byMsgRes.status).toBe(200);
    const byMsg = (await byMsgRes.json()) as {
      sessions: { id: string; title: string }[];
    };
    expect(byMsg.sessions).toHaveLength(1);
    expect(byMsg.sessions[0].id).toBe(session1Id);

    // Search with no matches
    const noMatchRes = await app.request("/api/sessions?q=tidakada", {
      headers: { cookie: adminCookie },
    });
    expect(noMatchRes.status).toBe(200);
    const noMatch = (await noMatchRes.json()) as { sessions: unknown[] };
    expect(noMatch.sessions).toHaveLength(0);

    // Empty/whitespace q returns all admin's sessions
    const allRes = await app.request("/api/sessions?q=%20%20", {
      headers: { cookie: adminCookie },
    });
    expect(allRes.status).toBe(200);
    const all = (await allRes.json()) as { sessions: unknown[] };
    expect(all.sessions).toHaveLength(2);
  });
});
