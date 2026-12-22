# Domain Glossary — PT CSAP Distribution DWH Chatbot

Istilah bisnis dan domain yang digunakan pada sistem Chatbot DWH untuk segmen Distribusi PT Catur Sentosa Adiprana Tbk (CSAP).

---

## Entitas Bisnis

- **Cabang (Branch)**: Unit operasional distribusi di kota/wilayah tertentu yang mengelola penjualan, gudang, dan pengiriman.
- **Divisi (Division)**: Lini bisnis utama dalam segmen distribusi, terdiri dari **Bahan Bangunan**, **Kimia**, dan **FMCG**.
- **SKU (Stock Keeping Unit)**: Satuan produk unik yang dijual dan disimpan di gudang.
- **Principal / Supplier**: Pemasok atau produsen barang yang dibeli oleh CSAP untuk didistribusikan.
- **Pelanggan / Toko (Customer)**: Mitra ritel, toko bangunan, atau pembeli B2B yang membeli barang dari cabang distribusi CSAP.
- **Salesman**: Tenaga penjual yang bertugas di cabang tertentu untuk menangani pelanggan dan target penjualan.

## Metrik & Konsep Domain

- **Omzet Kotor (Gross Sales)**: Total nilai penjualan sebelum dikurangi retur dan diskon.
- **Omzet Bersih (Net Sales)**: Total nilai penjualan dikurangi nilai retur penjualan.
- **Retur Penjualan (Sales Return)**: Barang yang dikembalikan oleh pelanggan beserta nilai pengurangannya.
- **Gross Margin**: Selisih antara omzet bersih dengan harga pokok penjualan (HPP/COGS), biasanya dinyatakan dalam nominal atau persentase.
- **Stok Tersedia (Available Stock)**: Jumlah unit SKU yang siap dijual di gudang cabang tertentu.
- **Slow-Moving / Dead Stock**: SKU dengan pergerakan penjualan sangat rendah atau tanpa transaksi penjualan dalam periode tertentu (misalnya > 90 hari).
- **Days of Inventory (DOI)**: Estimasi berapa hari stok saat ini akan habis berdasarkan rata-rata penjualan harian.
- **Aging AR (Account Receivable Aging)**: Pengelompokan piutang pelanggan berdasarkan umur jatuh tempo (misalnya: belum jatuh tempo, 1–30 hari, 31–60 hari, 61–90 hari, > 90 hari).
- **Target Penjualan (Sales Target)**: Nilai target omzet yang ditetapkan untuk setiap **Salesman** pada periode bulan tertentu di cabang/divisinya.
- **Sales Achievement**: Persentase pencapaian realisasi **Omzet Bersih** terhadap **Target Penjualan** pada periode yang sama.
- **Purchase Order (PO) & Lead Time**: Dokumen pemesanan barang ke **Principal / Supplier** beserta selisih hari antara tanggal PO dan tanggal penerimaan barang di gudang (*lead time*).

## Konsep Antarmuka & BI

- **Dashboard**: Kanvas visual interaktif yang menampilkan kumpulan **Widget** dari satu atau beberapa hasil analisis data.
- **Widget**: Komponen visual individual di dalam **Dashboard**, berupa **KPI Card** (ringkasan angka utama), **Chart** (grafik), atau **Data Table** (tabel data).
- **Slicer**: Kontrol filter global pada **Dashboard** (misalnya rentang tanggal, Cabang, atau Divisi) yang menyaring data seluruh **Widget** secara bersamaan.
- **MDL Studio**: Antarmuka visual khusus **Admin** untuk mengelola koneksi sumber data DWH, memetakan tabel dan relasi dalam bentuk ERD, mengatur kolom yang boleh diakses chatbot, serta mendefinisikan deskripsi bisnis dan metrik yang belum terpetakan.
- **Orphaned Column**: Kolom pada definisi semantik yang tidak lagi ditemukan di skema DWH aktual setelah sinkronisasi ulang (*schema drift*).
- **Admin**: Peran pengguna yang berwenang mengatur koneksi DWH dan mengubah definisi semantik di **MDL Studio**, terpisah dari pengguna biasa yang hanya memakai Chatbot dan Dashboard.
