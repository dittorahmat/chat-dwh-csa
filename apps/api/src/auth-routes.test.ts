import { describe, expect, test } from "bun:test";
import { createApp } from "./app";

describe("API route authentication guard", () => {
  const app = createApp({} as any, undefined, {
    auth: { api: { getSession: async () => null } } as any,
  });

  const protectedRoutes: Array<{ method: "GET" | "POST" | "PATCH" | "DELETE"; path: string }> = [
    { method: "POST", path: "/api/chat" },
    { method: "POST", path: "/api/dashboard/query" },
    { method: "GET", path: "/api/dashboards" },
    { method: "POST", path: "/api/dashboards" },
    { method: "GET", path: "/api/dashboards/test-id" },
    { method: "PATCH", path: "/api/dashboards/test-id" },
    { method: "DELETE", path: "/api/dashboards/test-id" },
    { method: "GET", path: "/api/sessions" },
    { method: "GET", path: "/api/insights/proactive" },
  ];

  for (const route of protectedRoutes) {
    test(`${route.method} ${route.path} returns 401 when unauthenticated`, async () => {
      const res = await app.request(route.path, {
        method: route.method,
        headers: route.method === "GET" ? undefined : { "Content-Type": "application/json" },
        body: route.method === "GET" ? undefined : JSON.stringify({}),
      });
      expect(res.status).toBe(401);
    });
  }
});
