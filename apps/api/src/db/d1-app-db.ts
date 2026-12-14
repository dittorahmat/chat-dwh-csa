import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";
import type { AppDb } from "./app-db";

export function createD1AppDb(d1: Parameters<typeof drizzle>[0]): AppDb {
  const db = drizzle(d1, { schema }) as unknown as AppDb["db"];
  return { db };
}
