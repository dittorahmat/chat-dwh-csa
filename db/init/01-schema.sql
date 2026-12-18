-- PT CSAP Distribution Synthetic DWH Schema
-- Domain entities: Cabang, Divisi, SKU, Pelanggan, Salesman, Sales (Omzet Bersih & Retur), Inventory (Stok Tersedia)

-- 1. Read-only role for application queries
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'csap_readonly') THEN
    CREATE ROLE csap_readonly WITH LOGIN PASSWORD 'csap_readonly_password';
  END IF;
END
$$;

-- 2. Dimension Tables
CREATE TABLE IF NOT EXISTS dim_cabang (
  cabang_id SERIAL PRIMARY KEY,
  kode_cabang VARCHAR(16) UNIQUE NOT NULL,
  nama_cabang VARCHAR(100) NOT NULL,
  region VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_divisi (
  divisi_id SERIAL PRIMARY KEY,
  kode_divisi VARCHAR(16) UNIQUE NOT NULL,
  nama_divisi VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_sku (
  sku_id SERIAL PRIMARY KEY,
  kode_sku VARCHAR(32) UNIQUE NOT NULL,
  nama_sku VARCHAR(150) NOT NULL,
  divisi_id INT NOT NULL REFERENCES dim_divisi(divisi_id),
  satuan VARCHAR(24) NOT NULL,
  harga_satuan NUMERIC(14, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_pelanggan (
  pelanggan_id SERIAL PRIMARY KEY,
  kode_pelanggan VARCHAR(32) UNIQUE NOT NULL,
  nama_toko VARCHAR(150) NOT NULL,
  segmen VARCHAR(50) NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id)
);

CREATE TABLE IF NOT EXISTS dim_salesman (
  salesman_id SERIAL PRIMARY KEY,
  kode_salesman VARCHAR(32) UNIQUE NOT NULL,
  nama_salesman VARCHAR(100) NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INT NOT NULL REFERENCES dim_divisi(divisi_id)
);

CREATE TABLE IF NOT EXISTS dim_principal (
  principal_id SERIAL PRIMARY KEY,
  kode_principal VARCHAR(32) UNIQUE NOT NULL,
  nama_principal VARCHAR(150) NOT NULL,
  kategori VARCHAR(50) NOT NULL
);

-- 3. Fact Tables
CREATE TABLE IF NOT EXISTS fact_penjualan (
  penjualan_id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INT NOT NULL REFERENCES dim_divisi(divisi_id),
  sku_id INT NOT NULL REFERENCES dim_sku(sku_id),
  pelanggan_id INT NOT NULL REFERENCES dim_pelanggan(pelanggan_id),
  salesman_id INT NOT NULL REFERENCES dim_salesman(salesman_id),
  qty_terjual INT NOT NULL,
  omzet_kotor NUMERIC(16, 2) NOT NULL,
  retur_penjualan NUMERIC(16, 2) NOT NULL DEFAULT 0,
  omzet_bersih NUMERIC(16, 2) GENERATED ALWAYS AS (omzet_kotor - retur_penjualan) STORED
);

CREATE TABLE IF NOT EXISTS fact_inventory (
  inventory_id BIGSERIAL PRIMARY KEY,
  tanggal_snapshot DATE NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  sku_id INT NOT NULL REFERENCES dim_sku(sku_id),
  stok_tersedia INT NOT NULL,
  stok_minimum INT NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS fact_purchasing (
  purchasing_id BIGSERIAL PRIMARY KEY,
  tanggal_po DATE NOT NULL,
  tanggal_terima DATE NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  principal_id INT NOT NULL REFERENCES dim_principal(principal_id),
  sku_id INT NOT NULL REFERENCES dim_sku(sku_id),
  qty_beli INT NOT NULL,
  nilai_pembelian NUMERIC(16, 2) NOT NULL,
  lead_time_hari INT GENERATED ALWAYS AS (tanggal_terima - tanggal_po) STORED
);

CREATE TABLE IF NOT EXISTS fact_aging_ar (
  aging_id BIGSERIAL PRIMARY KEY,
  tanggal_snapshot DATE NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  pelanggan_id INT NOT NULL REFERENCES dim_pelanggan(pelanggan_id),
  belum_jatuh_tempo NUMERIC(16, 2) NOT NULL DEFAULT 0,
  aging_1_30 NUMERIC(16, 2) NOT NULL DEFAULT 0,
  aging_31_60 NUMERIC(16, 2) NOT NULL DEFAULT 0,
  aging_61_90 NUMERIC(16, 2) NOT NULL DEFAULT 0,
  aging_gt_90 NUMERIC(16, 2) NOT NULL DEFAULT 0,
  total_piutang NUMERIC(16, 2) GENERATED ALWAYS AS (belum_jatuh_tempo + aging_1_30 + aging_31_60 + aging_61_90 + aging_gt_90) STORED
);

CREATE TABLE IF NOT EXISTS fact_sales_targets (
  target_id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL,
  cabang_id INT NOT NULL REFERENCES dim_cabang(cabang_id),
  divisi_id INT NOT NULL REFERENCES dim_divisi(divisi_id),
  salesman_id INT NOT NULL REFERENCES dim_salesman(salesman_id),
  target_omzet NUMERIC(16, 2) NOT NULL,
  UNIQUE (tanggal, salesman_id)
);

-- 4. Grant read-only permissions to csap_readonly
GRANT USAGE ON SCHEMA public TO csap_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO csap_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO csap_readonly;
