-- PT CSAP Distribution Synthetic DWH Schema (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS dim_cabang (
  cabang_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_cabang TEXT UNIQUE NOT NULL,
  nama_cabang TEXT NOT NULL,
  region TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_divisi (
  divisi_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_divisi TEXT UNIQUE NOT NULL,
  nama_divisi TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_sku (
  sku_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_sku TEXT UNIQUE NOT NULL,
  nama_sku TEXT NOT NULL,
  divisi_id INTEGER NOT NULL REFERENCES dim_divisi(divisi_id),
  satuan TEXT NOT NULL,
  harga_satuan REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_pelanggan (
  pelanggan_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_pelanggan TEXT UNIQUE NOT NULL,
  nama_toko TEXT NOT NULL,
  segmen TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id)
);

CREATE TABLE IF NOT EXISTS dim_salesman (
  salesman_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_salesman TEXT UNIQUE NOT NULL,
  nama_salesman TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INTEGER NOT NULL REFERENCES dim_divisi(divisi_id)
);

CREATE TABLE IF NOT EXISTS dim_principal (
  principal_id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_principal TEXT UNIQUE NOT NULL,
  nama_principal TEXT NOT NULL,
  kategori TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fact_penjualan (
  penjualan_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INTEGER NOT NULL REFERENCES dim_divisi(divisi_id),
  sku_id INTEGER NOT NULL REFERENCES dim_sku(sku_id),
  pelanggan_id INTEGER NOT NULL REFERENCES dim_pelanggan(pelanggan_id),
  salesman_id INTEGER NOT NULL REFERENCES dim_salesman(salesman_id),
  qty_terjual INTEGER NOT NULL,
  omzet_kotor REAL NOT NULL,
  retur_penjualan REAL NOT NULL DEFAULT 0,
  omzet_bersih REAL GENERATED ALWAYS AS (omzet_kotor - retur_penjualan) STORED
);

CREATE TABLE IF NOT EXISTS fact_inventory (
  inventory_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal_snapshot TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  sku_id INTEGER NOT NULL REFERENCES dim_sku(sku_id),
  stok_tersedia INTEGER NOT NULL,
  stok_minimum INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS fact_purchasing (
  purchasing_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal_po TEXT NOT NULL,
  tanggal_terima TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  principal_id INTEGER NOT NULL REFERENCES dim_principal(principal_id),
  sku_id INTEGER NOT NULL REFERENCES dim_sku(sku_id),
  qty_beli INTEGER NOT NULL,
  nilai_pembelian REAL NOT NULL,
  lead_time_hari INTEGER GENERATED ALWAYS AS (CAST(julianday(tanggal_terima) - julianday(tanggal_po) AS INTEGER)) STORED
);

CREATE TABLE IF NOT EXISTS fact_aging_ar (
  aging_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal_snapshot TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  pelanggan_id INTEGER NOT NULL REFERENCES dim_pelanggan(pelanggan_id),
  belum_jatuh_tempo REAL NOT NULL DEFAULT 0,
  aging_1_30 REAL NOT NULL DEFAULT 0,
  aging_31_60 REAL NOT NULL DEFAULT 0,
  aging_61_90 REAL NOT NULL DEFAULT 0,
  aging_gt_90 REAL NOT NULL DEFAULT 0,
  total_piutang REAL GENERATED ALWAYS AS (belum_jatuh_tempo + aging_1_30 + aging_31_60 + aging_61_90 + aging_gt_90) STORED
);

CREATE TABLE IF NOT EXISTS fact_sales_targets (
  target_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal TEXT NOT NULL,
  cabang_id INTEGER NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INTEGER NOT NULL REFERENCES dim_divisi(divisi_id),
  salesman_id INTEGER NOT NULL REFERENCES dim_salesman(salesman_id),
  target_omzet REAL NOT NULL,
  UNIQUE (tanggal, salesman_id)
);
