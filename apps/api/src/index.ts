import { createApp } from "./app";
import { createAuth, seedAdminUser } from "./auth/auth";
import { pgDwhClient } from "./db";
import { createAppDb } from "./db/app-db";

const port = Number(process.env.PORT ?? 3001);
const appDb = createAppDb();
const auth = createAuth(appDb);

await seedAdminUser(auth, appDb);

const app = createApp(pgDwhClient, undefined, { auth, appDb });

console.log(`CSAP DWH API listening on http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
};
