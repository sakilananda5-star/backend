# Product Requirements Document Backend

**Produk:** Sistem Informasi Manajemen Persediaan Barang Kerudung — Toko Hijab Sakila  
**Versi:** 0.1.0 · **Status:** Draft untuk persetujuan SOT backend  
**Stack yang diusulkan:** Express.js, Node.js, MySQL 8+, `mysql2/promise`; tanpa ORM.  
**Seed dan model awal:** [`../database/demoData.sql`](../database/demoData.sql)

## 1. Product Vision

Menyediakan REST API yang aman dan konsisten untuk membantu Toko Hijab Sakila mengelola persediaan kerudung per SKU/varian, melacak setiap perubahan stok, mengenali stok rendah, memproses restock, serta menyajikan laporan yang dapat diaudit. Backend menjadi sumber data persisten untuk frontend React yang sekarang memakai data dummy.

## 2. Problem Statement

Prototype frontend menampilkan katalog, stok, pemasok, mutasi, restock, dan laporan dari state in-memory. Perubahan hilang saat sesi berakhir, autentikasi/otorisasi belum nyata, dan tidak ada transaksi database untuk mencegah stok negatif atau menjamin mutasi serta saldo tersimpan bersamaan. Backend harus menyediakan satu sumber data, kontrol akses, validasi domain, dan jejak perubahan.

## 3. Goals

- Menyediakan API JSON `/api/v1` untuk semua modul inventaris yang sudah ada di frontend.
- Menyimpan master data serta transaksi persediaan di MySQL dengan foreign key dan constraint.
- Menjamin penerimaan, pengeluaran, opname, dan perubahan restock atomik serta memiliki audit trail.
- Menghitung alert dan rekomendasi restock secara konsisten dengan aturan baseline SOT.
- Menyediakan autentikasi Bearer JWT dan otorisasi berbasis peran.
- Menyediakan laporan stok, mutasi, dan kebutuhan restock; ekspor PDF/XLSX tetap bergantung pada persetujuan serta validasi format laporan.

## 4. Non-Goals

- Mengubah atau menambah alur UI, brand, atau navigasi frontend.
- Mengirim email/WhatsApp nyata, membuat purchase order eksternal, atau mengakses data produksi.
- Integrasi perangkat barcode, gateway, scheduler, atau deployment produksi pada fase fondasi.
- Menentukan aturan bisnis yang masih menunggu owner, termasuk formula restock final, proses pembatalan transaksi, dan isi laporan final.
- Menganggap angka, kontak, transaksi, atau statistik seed sebagai catatan operasional yang valid.

## 5. Target Consumer dan Actor

| Aktor | Kebutuhan utama | Akses target |
|---|---|---|
| Owner | Melihat dashboard/laporan, mengelola konfigurasi, menyetujui dan membatalkan restock, mengesahkan opname | Seluruh modul sesuai audit trail |
| Admin Gudang | Mengelola produk/varian dan pemasok, mencatat barang masuk/keluar dan opname | Operasional gudang; tidak mengelola akun Owner |
| Frontend React | Memuat dan mengubah data melalui kontrak REST | Bearer JWT; hanya operasi yang diizinkan untuk aktor aktif |

Seed akun Owner di SQL berstatus `pending_setup` dan tidak memiliki password hash. Akun belum dapat login sampai bootstrap/credential setup disepakati dan password disimpan sebagai hash. Seed tidak menyediakan password demo.

## 6. Database Schema Overview

`demoData.sql` mendefinisikan schema awal, constraint, fixture frontend, dan tabel operasional. Jalankan hanya pada database demo kosong; bukan migration produksi. Kolom waktu memakai waktu lokal `Asia/Jakarta` dan tipe `DATETIME`.

| Tabel | Tujuan |
|---|---|
| `users`, `revoked_tokens` | Akun, peran, status akun, dan pencabutan JWT |
| `categories`, `suppliers`, `supplier_categories` | Kategori dan pemasok beserta label kategori bahan yang disuplai |
| `products`, `product_variants` | Model produk dan SKU per kombinasi bahan/model/warna/ukuran; stok, safety stock, harga, supplier utama |
| `stock_transactions`, `stock_transaction_items` | Header dan baris barang masuk/keluar/adjustment; snapshot saldo dapat disimpan untuk transaksi baru |
| `stock_opnames`, `stock_opname_items` | Hitung sistem/fisik, selisih, alasan, dan kaitan adjustment |
| `restock_requests`, `restock_request_history` | Usulan, persetujuan/pesanan/penerimaan/pembatalan dan riwayat status |
| `notifications` | Notifikasi aplikasi; kanal eksternal tidak aktif tanpa approval/integrasi |
| `app_settings` | Identitas toko, aturan stok, formula baseline, dan konfigurasi terpilih |
| `demo_movement_metrics` | Fixture grafik dashboard/laporan frontend saja; bukan ledger produksi |

Relasi dan aturan penting:
- Satu product dapat mempunyai banyak `product_variants`; `sku` unik dan barcode opsional.
- `stock_on_hand` dan `safety_stock` tidak negatif. Nilai stok negatif ditolak di service dan database.
- Alert aktif bila `stock_on_hand <= safety_stock`.
- Jenis transaksi di API: `stock_in`, `stock_out`, `stock_adjustment`; item menyimpan kuantitas positif, arah ditentukan jenis transaksi.
- Transaksi baru harus mencatat perubahan saldo dan item transaksi dalam satu database transaction.
- Data mutasi Oktober 2026 tidak membentuk ledger lengkap. Saldo seed berasal langsung dari `initialProducts`; jangan mengurangi/menambah saldo dengan mengimpor ulang histori.
- Nilai metrik chart berasal dari konstanta dummy `chartData` dan `dataMap` frontend dan tidak boleh dipakai untuk saldo atau laporan produksi.
- Status restock `suggested` dihitung untuk setiap varian stok rendah yang belum punya request. Tabel request menyimpan aksi/status yang benar-benar dicatat.

## 7. Functional Requirements

### Identitas dan akses
- **FR-01:** API mengautentikasi pengguna aktif melalui JWT Bearer; password hanya disimpan sebagai hash adaptif dan tidak pernah dikembalikan.
- **FR-02:** API membatasi akses menurut peran Owner/Admin Gudang, memeriksa status akun, serta merekam aktor pada perubahan persediaan.
- **FR-03:** Owner dapat melihat dan mengubah profilnya serta mengelola akun pengguna yang diizinkan.

### Dashboard dan konfigurasi
- **FR-04:** Dashboard menyajikan unit stok, jumlah SKU, jumlah stok rendah, estimasi nilai stok, dan ringkasan gerakan pada rentang waktu yang diminta.
- **FR-05:** Ringkasan produksi dihitung dari transaksi terkonfirmasi dan saldo varian; fixture `demo_movement_metrics` hanya untuk demonstrasi, bukan fallback data produksi.
- **FR-06:** Owner dapat membaca/mengubah konfigurasi toko dan safety stock minimum; perubahan safety stock langsung tercermin pada alert.

### Master data
- **FR-07:** Aktor berizin dapat CRUD kategori dan pemasok; penghapusan ditolak bila data masih direferensikan, kecuali aturan arsip telah disetujui.
- **FR-08:** Aktor berizin dapat CRUD produk dan varian, termasuk SKU, barcode, material, model, warna/motif, ukuran, harga, kategori, supplier utama, safety stock, dan status.
- **FR-09:** SKU harus unik; harga dan safety stock harus non-negatif; supplier/kategori harus merujuk entitas aktif yang valid.
- **FR-10:** Daftar produk/varian mendukung pencarian, filter kategori/status stok, pengurutan, dan pagination.

### Pergerakan persediaan
- **FR-11:** Barang masuk menambah stok hanya saat dikonfirmasi; input mencakup varian, jumlah positif, referensi faktur/surat jalan, supplier opsional, catatan, waktu, dan petugas.
- **FR-12:** Barang keluar mengurangi stok hanya bila tersedia; permintaan yang melampaui stok ditolak tanpa perubahan parsial.
- **FR-13:** Satu transaksi bisnis dapat berisi beberapa item; semua saldo dan baris ledger disimpan atomik.
- **FR-14:** Stock opname menyimpan stok sistem, stok fisik, selisih, alasan, petugas, waktu, dan adjustment terkait. Tidak ada perubahan histori yang menghapus jejak.
- **FR-15:** Mutasi kronologis dapat difilter berdasarkan jenis, SKU, petugas, referensi, dan rentang waktu.

### Restock dan notifikasi
- **FR-16:** Alert stok rendah aktif bila `stock_on_hand <= safety_stock`, dievaluasi setelah transaksi, adjustment, dan perubahan safety stock.
- **FR-17:** Rekomendasi baseline per varian adalah `max(2 * safety_stock - stock_on_hand, safety_stock)`; formula final harus disahkan owner sebelum dianggap final.
- **FR-18:** Owner dapat menyetujui, menerbitkan status pesanan (PO lokal), menerima, menolak, membatalkan dengan alasan, atau memulihkan usulan sesuai transisi status yang disetujui.
- **FR-19:** Setiap perubahan restock disimpan pada `restock_request_history`; tidak ada pesanan atau komunikasi eksternal nyata.
- **FR-20:** Notifikasi in-app dapat dicatat dan ditandai terbaca. Pengiriman email/WhatsApp harus tetap nonaktif sampai provider, kredensial, persetujuan, retry, dan batas biaya disahkan.

### Laporan
- **FR-21:** Owner dapat meminta laporan posisi stok, mutasi, dan kebutuhan restock dengan filter periode, SKU, kategori, pemasok, jenis transaksi, serta petugas yang relevan.
- **FR-22:** Laporan menggunakan data transaksi terkonfirmasi dan saldo aktual, bukan fixture metrik demo.
- **FR-23:** Format ekspor target PDF/XLSX perlu disetujui; API dan implementasi ekspor tidak boleh mengklaim file tersedia sebelum format/otorisasi disahkan.

## 8. Non-Functional Requirements

- **NFR-01 Keamanan query:** Semua input SQL memakai placeholder parameter `?` melalui `mysql2/promise`; identifier/order-by dinamis menggunakan allowlist, bukan interpolasi atau concatenation string.
- **NFR-02 Transaksi SQL:** Perubahan header, item, saldo, opname, dan log status yang terkait memakai `beginTransaction`/`commit`/`rollback`; baris saldo dikunci dengan `SELECT ... FOR UPDATE` untuk mencegah race condition.
- **NFR-03 Respons seragam:** Semua respons API memakai `{ success, message, data, meta }`; error tidak mengungkap stack trace, SQL, token, hash password, atau rahasia.
- **NFR-04 Error handling:** Middleware error pusat memetakan kesalahan validasi, autentikasi, otorisasi, konflik, dan internal ke status HTTP yang sesuai; kegagalan tidak disamarkan sebagai sukses.
- **NFR-05 Otorisasi:** Default-deny untuk route privat; validasi JWT signature/expiry/issuer/audience, role, dan status akun.
- **NFR-06 Data integrity:** InnoDB, foreign key, unique key, check constraints; saldo tidak boleh negatif dan histori transaksi tidak dihapus fisik.
- **NFR-07 Operasional:** Rahasia via environment, konfigurasi pool terbatas, health check memeriksa proses dan koneksi DB dengan timeout, log terstruktur tanpa PII/credential.
- **NFR-08 Performa:** Indeks sesuai filter umum; pagination wajib untuk daftar; hindari N+1 query.
- **NFR-09 Waktu:** Simpan waktu konsisten, API mengirim ISO-8601 dengan offset/UTC yang disepakati; seed lokal memakai Asia/Jakarta.
- **NFR-10 Maintainability:** JavaScript modular; pisahkan routes, controllers, services, repositories, middleware, config, dan utils.

## 9. Keputusan Menunggu Persetujuan

1. Sahkan formula restock dan status/transisi pembatalan serta penerimaan.
2. Tentukan kebutuhan multi-item transaksi dan batasan role secara rinci.
3. Bootstrap awal akun Owner dan kebijakan reset password.
4. Tetapkan format/kolom laporan PDF/XLSX dan kapan ekspor diimplementasikan.
5. Putuskan barcode, notifikasi eksternal, retensi audit, dan kebijakan arsip/hapus master data.

**Stack backend:** pengguna telah secara eksplisit menyetujui Express.js + MySQL untuk artefak backend ini. Target Laravel yang masih tertulis di SOT frontend belum diubah; implementasi kode tetap memerlukan persetujuan phase tersendiri dan penyelesaian konflik dokumentasi sebelum Phase 1.
