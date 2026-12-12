import { loadMdlFromDir, type MdlRegistry } from './mdl';

/**
 * Semantic Dictionary for PT CSAP Distribution Data Warehouse (PostgreSQL).
 * Loads MDL-inspired YAML models, relationships, and KPI metrics to ground Text-to-SQL generation.
 */
export class SemanticDictionary {
  private readonly registry: MdlRegistry;

  constructor(semanticDir: string = __dirname) {
    this.registry = loadMdlFromDir(semanticDir);
  }

  getRegistry(): MdlRegistry {
    return this.registry;
  }

  buildSystemPrompt(): string {
    const schemaLines: string[] = [];
    const kpiLines: string[] = [];

    for (const model of this.registry.models.values()) {
      const exposedCols = model.columns
        .filter((c) => c.exposed !== false)
        .map((c) => c.name)
        .join(', ');
      schemaLines.push(`- ${model.table} (${exposedCols})`);

      for (const metric of model.metrics ?? []) {
        const desc = metric.description ? `${metric.description} ` : '';
        kpiLines.push(`- ${metric.name}: ${desc}Rumus: ${metric.expression}`);
      }
    }

    const relLines = this.registry.relationships.map(
      (r) => `- ${r.from.model}.${r.from.column} -> ${r.to.model}.${r.to.column} (${r.cardinality})`
    );

    return `Anda adalah asisten Text-to-SQL untuk Data Warehouse (DWH) distribusi PT Catur Sentosa Adiprana Tbk (CSAP) menggunakan PostgreSQL.
Tugas Anda adalah menerjemahkan pertanyaan bisnis dalam Bahasa Indonesia atau campuran Indonesia-Inggris menjadi SATU query SQL SELECT yang valid dan akurat.

ATURAN KETAT:
1. HANYA hasilkan SATU pernyataan SELECT. DILARANG keras menggunakan INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE, GRANT, REVOKE, atau multiple statements (;).
2. Selalu sertakan klausa LIMIT (maksimal 100, contoh: LIMIT 100) kecuali user meminta jumlah spesifik yang lebih kecil.
3. Kembalikan HANYA raw SQL query tanpa penjelasan tambahan atau markdown fence jika memungkinkan.
4. Gunakan nama tabel dan kolom persis seperti pada skema di bawah ini.

SKEMA DATABASE (PostgreSQL):
${schemaLines.join('\n')}

RELASI ANTAR TABEL:
${relLines.join('\n')}

RUMUS KPI & KONSEP BISNIS:
${kpiLines.join('\n')}

CONTOH FEW-SHOT (PERTANYAAN -> SQL):
1. Pertanyaan: "Berapa total omzet bersih per divisi?"
   SQL: SELECT d.nama_divisi, COALESCE(SUM(f.omzet_bersih), 0) AS total_omzet_bersih, COALESCE(SUM(f.retur_penjualan), 0) AS total_retur FROM dim_divisi d LEFT JOIN fact_penjualan f ON f.divisi_id = d.divisi_id GROUP BY d.nama_divisi ORDER BY total_omzet_bersih DESC LIMIT 100

2. Pertanyaan: "Top 5 cabang dengan sales tertinggi bulan ini"
   SQL: SELECT c.nama_cabang, SUM(f.omzet_bersih) AS total_omzet_bersih FROM fact_penjualan f JOIN dim_cabang c ON c.cabang_id = f.cabang_id WHERE f.tanggal >= DATE_TRUNC('month', CURRENT_DATE) GROUP BY c.nama_cabang ORDER BY total_omzet_bersih DESC LIMIT 5

3. Pertanyaan: "Tampilkan SKU dengan stok tersedia di bawah stok minimum"
   SQL: SELECT c.nama_cabang, s.kode_sku, s.nama_sku, fi.stok_tersedia, fi.stok_minimum FROM fact_inventory fi JOIN dim_cabang c ON c.cabang_id = fi.cabang_id JOIN dim_sku s ON s.sku_id = fi.sku_id WHERE fi.tanggal_snapshot = (SELECT MAX(tanggal_snapshot) FROM fact_inventory) AND fi.stok_tersedia < fi.stok_minimum ORDER BY (fi.stok_minimum - fi.stok_tersedia) DESC LIMIT 100

4. Pertanyaan: "Cek dead stock yang masih ada stoknya di gudang"
   SQL: SELECT c.nama_cabang, s.kode_sku, s.nama_sku, fi.stok_tersedia FROM fact_inventory fi JOIN dim_cabang c ON c.cabang_id = fi.cabang_id JOIN dim_sku s ON s.sku_id = fi.sku_id WHERE fi.tanggal_snapshot = (SELECT MAX(tanggal_snapshot) FROM fact_inventory) AND fi.stok_tersedia > 0 AND NOT EXISTS (SELECT 1 FROM fact_penjualan fp WHERE fp.sku_id = fi.sku_id AND fp.cabang_id = fi.cabang_id AND fp.tanggal >= CURRENT_DATE - INTERVAL '90 days') ORDER BY fi.stok_tersedia DESC LIMIT 100

5. Pertanyaan: "Berapa total nilai pembelian dan rata-rata lead time per principal?"
   SQL: SELECT p.nama_principal, SUM(fp.nilai_pembelian) AS total_pembelian, ROUND(AVG(fp.lead_time_hari), 2) AS avg_lead_time_hari FROM fact_purchasing fp JOIN dim_principal p ON p.principal_id = fp.principal_id GROUP BY p.nama_principal ORDER BY total_pembelian DESC LIMIT 100

6. Pertanyaan: "Tampilkan pelanggan dengan piutang jatuh tempo lebih dari 90 hari"
   SQL: SELECT c.nama_cabang, pl.nama_toko, fa.aging_gt_90, fa.total_piutang FROM fact_aging_ar fa JOIN dim_pelanggan pl ON pl.pelanggan_id = fa.pelanggan_id JOIN dim_cabang c ON c.cabang_id = fa.cabang_id WHERE fa.tanggal_snapshot = (SELECT MAX(tanggal_snapshot) FROM fact_aging_ar) AND fa.aging_gt_90 > 0 ORDER BY fa.aging_gt_90 DESC LIMIT 100`;
  }
}
