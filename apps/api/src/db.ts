import { Pool } from "pg";
import type { DwhClient, QueryResult } from "./app";

const connectionString =
  process.env.DATABASE_URL ??
  "postgres://csap_readonly:csap_readonly_password@localhost:5432/csap_dwh";

export function createPgDwhClient(
  connStr: string,
  existingPool?: Pool
): DwhClient {
  const clientPool = existingPool ?? new Pool({ connectionString: connStr });
  return {
    async ping(): Promise<boolean> {
      try {
        const res = await clientPool.query("SELECT 1 AS ok");
        return res.rowCount === 1;
      } catch {
        return false;
      }
    },

    async executeQuery(sql: string): Promise<QueryResult> {
      const res = await clientPool.query<Record<string, unknown>>(sql);
      const columns = res.fields.map((f) => f.name);
      return {
        rows: res.rows,
        columns,
      };
    },
  };
}

export const pool = new Pool({ connectionString });

export const pgDwhClient: DwhClient = createPgDwhClient(connectionString, pool);
