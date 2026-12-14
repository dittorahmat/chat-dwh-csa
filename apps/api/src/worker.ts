import { createApp, type AppEnv } from "./app";
import { createAuth, seedAdminUser } from "./auth/auth";
import { createPgDwhClient } from "./db";
import { createD1AppDb } from "./db/d1-app-db";
import { SemanticDictionary } from "./semantic/dictionary";
import { loadMdlFromStrings } from "./semantic/mdl";
import dimensionsYml from "./semantic/models/dimensions.yml";
import financeYml from "./semantic/models/finance.yml";
import inventoryYml from "./semantic/models/inventory.yml";
import purchasingYml from "./semantic/models/purchasing.yml";
import salesYml from "./semantic/models/sales.yml";
import relationshipsYml from "./semantic/relationships.yml";

const semanticDictionary = new SemanticDictionary(
  loadMdlFromStrings(
    [dimensionsYml, financeYml, inventoryYml, purchasingYml, salesYml],
    relationshipsYml
  )
);

export interface Env {
  csap_dwh_db: Parameters<typeof createD1AppDb>[0];
  ASSETS: { fetch(request: Request): Promise<Response> };
  DATABASE_URL: string;
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  LLM_PROVIDER?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  CORS_ORIGIN?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    const envRecord: AppEnv = {
      DATABASE_URL: env.DATABASE_URL,
      GEMINI_API_KEY: env.GEMINI_API_KEY,
      GEMINI_MODEL: env.GEMINI_MODEL ?? "gemini-2.5-flash",
      LLM_PROVIDER: env.LLM_PROVIDER ?? "gemini",
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL ?? url.origin,
      CORS_ORIGIN: env.CORS_ORIGIN ?? url.origin,
    };

    try {
      const appDb = createD1AppDb(env.csap_dwh_db);
      const auth = createAuth(appDb, envRecord);
      await seedAdminUser(auth, appDb);
      const dwhClient = createPgDwhClient(env.DATABASE_URL);
      const app = createApp(dwhClient, undefined, {
        auth,
        appDb,
        env: envRecord,
        semanticDictionary,
      });

      return await app.fetch(request);
    } catch (err) {
      console.error("Worker error:", err);
      return Response.json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 500 }
      );
    }
  },
};
