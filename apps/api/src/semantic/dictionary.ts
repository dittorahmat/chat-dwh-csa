import { loadMdlFromDir, type MdlRegistry } from './mdl';

/**
 * Semantic Dictionary for PT CSAP Distribution Data Warehouse (PostgreSQL).
 * Loads MDL-inspired YAML models, relationships, and KPI metrics to ground Text-to-SQL generation.
 */
export class SemanticDictionary {
  private readonly registry: MdlRegistry;

  constructor(semanticDirOrRegistry: string | MdlRegistry = typeof __dirname !== "undefined" ? __dirname : "") {
    this.registry =
      typeof semanticDirOrRegistry === "string"
        ? loadMdlFromDir(semanticDirOrRegistry)
        : semanticDirOrRegistry;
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

  /**
   * Builds a business-friendly summary of exposed models, columns, and metrics
   * from the loaded MDL registry, strictly respecting selective exposure.
   */
  buildDataAvailabilitySummary(): string {
    const modelLines: string[] = [];
    const metricLines: string[] = [];

    for (const model of this.registry.models.values()) {
      if ((model as { exposed?: boolean }).exposed === false) continue;

      const exposedCols = model.columns
        .filter((c) => c.exposed !== false)
        .map((c) => c.name);
      if (exposedCols.length === 0) continue;

      const label = model.description ? `${model.description} (\`${model.table}\`)` : `\`${model.table}\``;
      modelLines.push(`- **${label}** — kolom tersedia: ${exposedCols.join(', ')}`);

      for (const metric of model.metrics ?? []) {
        const metricDesc = metric.description ? `: ${metric.description}` : '';
        metricLines.push(`- **${metric.name}**${metricDesc}`);
      }
    }

    const sections = [
      'Berikut adalah data dan metrik Data Warehouse (DWH) CSAP yang tersedia untuk dianalisis:',
      '',
      '**Tabel & Entitas yang Tersedia:**',
      ...modelLines,
    ];

    if (metricLines.length > 0) {
      sections.push('', '**Metrik Bisnis Utama:**', ...metricLines);
    }

    sections.push(
      '',
      'Anda dapat menanyakan analisis seperti total omzet bersih per divisi, performa cabang, stok tersedia/dead stock, lead time principal, atau aging piutang pelanggan.'
    );

    return sections.join('\n');
  }
}

const DATA_AVAILABILITY_PATTERNS = [
  /\b(akses\s+data|data\s+apa\s+saja|tabel\s+apa\s+saja|daftar\s+tabel|list\s+tabel|skema\s+apa|available\s+data|what\s+data|what\s+tables)\b/i,
  /\b(punya\s+data\s+apa|ada\s+data\s+apa|bisa\s+analisis\s+apa|bisa\s+tanya\s+apa|fitur\s+apa\s+saja|data\s+yang\s+tersedia)\b/i,
  /\b(bisa\s+bantu\s+apa|bisa\s+ngapain|contoh\s+pertanyaan|modul\s+apa\s+saja)\b/i,
];

/**
 * Detects meta/exploratory questions asking about available data, tables, or capabilities
 * so they can be answered directly from the semantic model without executing SQL.
 */
export function isDataAvailabilityQuestion(message: string): boolean {
  const normalized = message.trim();
  return DATA_AVAILABILITY_PATTERNS.some((pattern) => pattern.test(normalized));
}

const GREETING_PATTERNS = [
  /^(?:(?:halo|hai|hi|hello|pagi|siang|sore|malam|selamat\s+(?:pagi|siang|sore|malam)|assalamualaikum|permisi)[\s,!.]*)+$/i,
  /^(?:terima\s+kasih|makasih|thanks|thank\s+you|ok|oke|siap)[!.,\s]*$/i,
  /\b(siapa\s+kamu|kamu\s+siapa|who\s+are\s+you)\b/i,
];

export function isGreetingOrSmallTalk(message: string): boolean {
  const normalized = message.trim();
  return GREETING_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function buildGreetingResponse(): string {
  return [
    "Halo! Saya adalah **CSAP DWH Assistant**, asisten analitik Data Warehouse distribusi PT CSAP.",
    "",
    "Anda dapat menanyakan data penjualan (omzet kotor, omzet bersih, retur, gross margin), stok & dead stock, pembelian & lead time principal, serta aging piutang pelanggan. Ketik pertanyaan bisnis Anda atau tanyakan *\"kita punya akses data apa saja?\"* untuk melihat daftar lengkapnya.",
  ].join("\n");
}

const DEFINITION_PATTERNS = [
  /\b(apa\s+itu|apa\s+artinya|maksudnya\s+apa|definisi|pengertian|bagaimana\s+cara\s+hitung|rumus|formula|apa\s+bedanya)\b/i,
];

export function isDefinitionQuestion(message: string): boolean {
  const normalized = message.trim();
  return DEFINITION_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function buildDefinitionSummary(
  message: string,
  dict: SemanticDictionary
): string | null {
  const lower = message.toLowerCase();
  const matchedMetrics: string[] = [];

  for (const model of dict.getRegistry().models.values()) {
    for (const metric of model.metrics ?? []) {
      const nameWords = metric.name.toLowerCase().replace(/_/g, " ");
      if (lower.includes(metric.name.toLowerCase()) || lower.includes(nameWords)) {
        const desc = metric.description ? `${metric.description} ` : "";
        matchedMetrics.push(`- **${metric.name}**: ${desc}(Rumus: \`${metric.expression}\`)`);
      }
    }
  }

  if (matchedMetrics.length === 0) {
    return null;
  }

  return [
    "Berikut definisi dan rumus metrik bisnis yang terdaftar di Semantic Model DWH CSAP:",
    "",
    ...matchedMetrics,
  ].join("\n");
}
