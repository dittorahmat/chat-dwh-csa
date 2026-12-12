-- Synthetic Seed Data for PT CSAP Distribution

INSERT INTO dim_cabang (kode_cabang, nama_cabang, region) VALUES
  ('JKT-01', 'Cabang Jakarta Barat', 'Jabodetabek'),
  ('SBY-01', 'Cabang Surabaya', 'Jawa Timur'),
  ('BDG-01', 'Cabang Bandung', 'Jawa Barat'),
  ('MDN-01', 'Cabang Medan', 'Sumatera')
ON CONFLICT (kode_cabang) DO NOTHING;

INSERT INTO dim_divisi (kode_divisi, nama_divisi) VALUES
  ('BB', 'Bahan Bangunan'),
  ('KM', 'Kimia'),
  ('FMCG', 'FMCG')
ON CONFLICT (kode_divisi) DO NOTHING;

INSERT INTO dim_sku (kode_sku, nama_sku, divisi_id, satuan, harga_satuan) VALUES
  ('SKU-BB-001', 'Semen Portland 50kg', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'BB'), 'Sak', 68000),
  ('SKU-BB-002', 'Cat Tembok Interior 5kg', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'BB'), 'Pail', 145000),
  ('SKU-KM-001', 'Thinner A Special 1L', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'KM'), 'Kaleng', 38000),
  ('SKU-KM-002', 'Resin Epoxy Industri 20kg', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'KM'), 'Drum', 920000),
  ('SKU-FM-001', 'Deterjen Bubuk 800g', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'FMCG'), 'Pack', 24000),
  ('SKU-FM-002', 'Minyak Goreng Kemasan 2L', (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'FMCG'), 'Pouch', 36000)
ON CONFLICT (kode_sku) DO NOTHING;

INSERT INTO dim_pelanggan (kode_pelanggan, nama_toko, segmen, cabang_id) VALUES
  ('CUST-001', 'Toko Bangunan Makmur Jaya', 'Retail Material', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'JKT-01')),
  ('CUST-002', 'UD Sumber Rejeki', 'Grosir', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'SBY-01')),
  ('CUST-003', 'CV Kimia Nusantara', 'Industri', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'BDG-01')),
  ('CUST-004', 'Minimarket Berkah', 'Modern Trade', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'MDN-01'))
ON CONFLICT (kode_pelanggan) DO NOTHING;

INSERT INTO dim_salesman (kode_salesman, nama_salesman, cabang_id, divisi_id) VALUES
  ('SLS-001', 'Andi Pratama', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'JKT-01'), (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'BB')),
  ('SLS-002', 'Budi Santoso', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'SBY-01'), (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'FMCG')),
  ('SLS-003', 'Citra Lestari', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'BDG-01'), (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'KM')),
  ('SLS-004', 'Dedi Kurniawan', (SELECT cabang_id FROM dim_cabang WHERE kode_cabang = 'MDN-01'), (SELECT divisi_id FROM dim_divisi WHERE kode_divisi = 'FMCG'))
ON CONFLICT (kode_salesman) DO NOTHING;

INSERT INTO fact_penjualan (tanggal, cabang_id, divisi_id, sku_id, pelanggan_id, salesman_id, qty_terjual, omzet_kotor, retur_penjualan) VALUES
  ('2026-03-01', 1, 1, 1, 1, 1, 200, 13600000, 340000),
  ('2026-03-02', 1, 1, 2, 1, 1, 50, 7250000, 0),
  ('2026-03-03', 2, 3, 5, 2, 2, 300, 7200000, 240000),
  ('2026-03-04', 3, 2, 4, 3, 3, 15, 13800000, 0),
  ('2026-03-05', 4, 3, 6, 4, 4, 250, 9000000, 180000);

INSERT INTO fact_inventory (tanggal_snapshot, cabang_id, sku_id, stok_tersedia, stok_minimum) VALUES
  ('2026-03-05', 1, 1, 450, 100),
  ('2026-03-05', 1, 2, 85, 25),
  ('2026-03-05', 2, 5, 620, 150),
  ('2026-03-05', 3, 4, 18, 10),
  ('2026-03-05', 4, 6, 310, 80);

INSERT INTO dim_principal (kode_principal, nama_principal, kategori) VALUES
  ('PRC-001', 'PT Semen Nusantara Tbk', 'Bahan Bangunan'),
  ('PRC-002', 'PT Kimia Industri Sejahtera', 'Kimia'),
  ('PRC-003', 'PT Unilever Indonesia Tbk', 'FMCG'),
  ('PRC-004', 'PT Warna Agung Jaya', 'Bahan Bangunan')
ON CONFLICT (kode_principal) DO NOTHING;

INSERT INTO fact_purchasing (tanggal_po, tanggal_terima, cabang_id, principal_id, sku_id, qty_beli, nilai_pembelian) VALUES
  ('2026-02-20', '2026-02-24', 1, 1, 1, 500, 29000000),
  ('2026-02-22', '2026-02-28', 1, 4, 2, 100, 12000000),
  ('2026-02-25', '2026-03-01', 2, 3, 5, 800, 16000000),
  ('2026-02-26', '2026-03-05', 3, 2, 4, 30, 22500000),
  ('2026-02-27', '2026-03-03', 4, 3, 6, 400, 12400000);

INSERT INTO fact_aging_ar (tanggal_snapshot, cabang_id, pelanggan_id, belum_jatuh_tempo, aging_1_30, aging_31_60, aging_61_90, aging_gt_90) VALUES
  ('2026-03-05', 1, 1, 12500000, 4500000, 1200000, 0, 0),
  ('2026-03-05', 2, 2, 8400000, 3200000, 2100000, 950000, 450000),
  ('2026-03-05', 3, 3, 15000000, 5000000, 0, 0, 0),
  ('2026-03-05', 4, 4, 6200000, 2800000, 1500000, 800000, 1100000);
