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
      rows: [{ cabang: "Jakarta", omzet: 1500000 }],
    }),
  };
}

function createMockLlm(): LLMProvider {
  return {
    generateSQL: async () => "SELECT 1 AS cabang, 1500000 AS omzet",
    summarizeResult: async (_q, _sql, rows) => `Ditemukan ${rows.length} baris.`,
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

describe("Saved dashboards CRUD & isolation", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    expect((await app.request("/api/dashboards")).status).toBe(401);
    expect(
      (
        await app.request("/api/dashboards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "Test" }),
        })
      ).status
    ).toBe(401);
    expect((await app.request("/api/dashboards/abc")).status).toBe(401);
    expect(
      (
        await app.request("/api/dashboards/abc", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "New" }),
        })
      ).status
    ).toBe(401);
    expect(
      (await app.request("/api/dashboards/abc", { method: "DELETE" })).status
    ).toBe(401);
  });

  it("creates, lists, gets, updates, and deletes a saved dashboard", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    const cookie = await signInAs(app, "admin@csap.local", "admin123");

    // Validation: missing title
    const badCreate = await app.request("/api/dashboards", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ title: "   ", widgets: [] }),
    });
    expect(badCreate.status).toBe(400);

    // Create
    const widgets = [{ id: "w1", title: "Omzet", type: "kpi" }];
    const slicers = [{ id: "s1", field: "cabang", values: ["Jakarta"] }];
    const createRes = await app.request("/api/dashboards", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        title: "Executive Sales",
        widgets,
        slicers,
        sourceSessionId: "sess-123",
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      dashboard: {
        id: string;
        title: string;
        widgets: unknown[];
        slicers: unknown[];
        sourceSessionId: string | null;
      };
    };
    expect(createdBody.dashboard.title).toBe("Executive Sales");
    expect(createdBody.dashboard.widgets).toEqual(widgets);
    expect(createdBody.dashboard.slicers).toEqual(slicers);
    expect(createdBody.dashboard.sourceSessionId).toBe("sess-123");

    const dashboardId = createdBody.dashboard.id;

    // List
    const listRes = await app.request("/api/dashboards", {
      headers: { cookie },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { dashboards: { id: string }[] };
    expect(listBody.dashboards).toHaveLength(1);
    expect(listBody.dashboards[0].id).toBe(dashboardId);

    // Get by id
    const getRes = await app.request(`/api/dashboards/${dashboardId}`, {
      headers: { cookie },
    });
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { dashboard: { title: string } };
    expect(getBody.dashboard.title).toBe("Executive Sales");

    // Update
    const updatedWidgets = [
      ...widgets,
      { id: "w2", title: "Margin", type: "bar" },
    ];
    const patchRes = await app.request(`/api/dashboards/${dashboardId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        title: "Executive Sales Q1",
        widgets: updatedWidgets,
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      dashboard: { title: string; widgets: unknown[] };
    };
    expect(patchBody.dashboard.title).toBe("Executive Sales Q1");
    expect(patchBody.dashboard.widgets).toEqual(updatedWidgets);

    // Delete
    const delRes = await app.request(`/api/dashboards/${dashboardId}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true });

    // Confirm deleted
    const afterDel = await app.request(`/api/dashboards/${dashboardId}`, {
      headers: { cookie },
    });
    expect(afterDel.status).toBe(404);
  });

  it("isolates dashboards per user (returns 404 for another user's dashboard)", async () => {
    const appDb = createAppDb(":memory:");
    const auth = createAuth(appDb);
    await seedAdminUser(auth, appDb);
    const app = createApp(createMockDwh(), createMockLlm(), { auth, appDb });

    const userACookie = await signInAs(app, "admin@csap.local", "admin123");
    const userBCookie = await signUpUser(
      app,
      "analyst@csap.local",
      "password123",
      "Analyst"
    );

    const createRes = await app.request("/api/dashboards", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: userACookie },
      body: JSON.stringify({ title: "Admin Private Dashboard", widgets: [] }),
    });
    expect(createRes.status).toBe(201);
    const { dashboard } = (await createRes.json()) as {
      dashboard: { id: string };
    };

    // User B list should be empty
    const listB = await app.request("/api/dashboards", {
      headers: { cookie: userBCookie },
    });
    expect(listB.status).toBe(200);
    expect((await listB.json()) as { dashboards: unknown[] }).toEqual({
      dashboards: [],
    });

    // User B cannot GET, PATCH, or DELETE User A's dashboard
    expect(
      (
        await app.request(`/api/dashboards/${dashboard.id}`, {
          headers: { cookie: userBCookie },
        })
      ).status
    ).toBe(404);

    expect(
      (
        await app.request(`/api/dashboards/${dashboard.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", cookie: userBCookie },
          body: JSON.stringify({ title: "Hijacked" }),
        })
      ).status
    ).toBe(404);

    expect(
      (
        await app.request(`/api/dashboards/${dashboard.id}`, {
          method: "DELETE",
          headers: { cookie: userBCookie },
        })
      ).status
    ).toBe(404);
  });
});
