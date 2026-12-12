import { Pool } from "pg";
import type { DwhClient, DwhSummaryRow } from "./app";

const connectionString =
  process.env.DATABASE_URL ??
  "postgres://csap_readonly:csap_readonly_password@localhost:5432/csap_dwh";

export const pool = new Pool({ connectionString });

export const pgDwhClient: DwhClient = {
  async ping(): Promise<boolean> {
    try {
      const res = await pool.query("SELECT 1 AS ok");
      return res.rowCount === 1;
    } catch {
      return false;
    }
  },

  async querySummary(_question: string): Promise<DwhSummaryRow[]> {
    const sql = `
      SELECT
        d.nama_divisi,
        COALESCE(SUM(f.omzet_bersih), 0)::TEXT AS total_omzet_bersih,
        COALESCE(SUM(f.retur_penjualan), 0)::TEXT AS total_retur
      FROM dim_divisi d
      LEFT JOIN fact_penjualan f ON f.divisi_id = d.divisi_id
      GROUP BY d.nama_divisi
      ORDER BY SUM(f.omzet_bersih) DESC NULLS LAST;
    `;
    const res = await pool.query<DwhSummaryRow>(sql);
    return res.rows;
  },
};
