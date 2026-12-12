import { createApp } from "./app";
import { pgDwhClient } from "./db";

const port = Number(process.env.PORT ?? 3001);
const app = createApp(pgDwhClient);

console.log(`CSAP DWH API listening on http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
};
