import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import type { AppDb } from "../db/app-db";
import * as schema from "../db/schema";

export function createAuth(
  appDb: Pick<AppDb, "db">,
  env: Record<string, string | undefined> = process.env
) {
  const secret =
    env.BETTER_AUTH_SECRET ||
    "dev-secret-change-in-production-32chars";
  const baseURL = env.BETTER_AUTH_URL || "http://localhost:3001";
  const trustedOrigins = [
    "http://localhost:5173",
    "http://localhost:3001",
    ...(env.CORS_ORIGIN ? [env.CORS_ORIGIN] : []),
  ];

  return betterAuth({
    database: drizzleAdapter(appDb.db, {
      provider: "sqlite",
      schema,
    }),
    secret,
    baseURL,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

export async function seedAdminUser(auth: AuthInstance, appDb: AppDb) {
  const email = process.env.ADMIN_EMAIL || "admin@csap.local";
  const password = process.env.ADMIN_PASSWORD || "admin123";
  const name = process.env.ADMIN_NAME || "Admin";

  const existing = await appDb.db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  await auth.api.signUpEmail({
    body: {
      name,
      email,
      password,
    },
  });
}
