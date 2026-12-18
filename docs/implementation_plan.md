# Backend Implementation Plan

**Status:** Rencana phase-gated; setiap fase memerlukan approval eksplisit sebelum mulai.  
**Stack:** Express.js + MySQL 8+ (`mysql2/promise`), JavaScript, tanpa ORM.  
**Acuan:** [`prd.md`](./prd.md), [`API_SPECH.md`](./API_SPECH.md), [`../database/demoData.sql`](../database/demoData.sql), [`../agent.md`](../agent.md).

## Struktur arsitektur yang dituju

```text
backend/
├── src/
│   ├── app.js
│   ├── server.js
│   ├── config/
│   │   ├── env.js
│   │   └── database.js
│   ├── middleware/
│   │   ├── authenticate.js
│   │   ├── authorize.js
│   │   ├── errorHandler.js
│   │   ├── notFound.js
│   │   └── validate.js
│   ├── repositories/
│   ├── services/
│   ├── controllers/
│   ├── routes/
│   └── utils/
│       ├── ApiError.js
│       ├── response.js
│       └── asyncHandler.js
├── tests/
├── .env.example
└── package.json
```

`backend/` adalah target arsitektur saja; fase dokumen ini tidak membuat folder atau kode tersebut. Route menerima request dan meneruskan ke controller; controller menangani HTTP; service memvalidasi aturan dan transaksi; repository mengandung query SQL berparameter; config membangun pool. Tidak ada query SQL di controller.

## Phase 0 — SOT Approval

**Tujuan:** menyepakati dokumen domain, kontrak API, model data, serta batas stack sebelum kode backend.

**Cakupan:** tinjau PRD, skema SQL demo, nama field/endpoint, role, status, rumus restock, dan titik integrasi frontend.

**Acceptance criteria:**
- Pengguna menyetujui `sot_backend/docs/prd.md`, `API_SPECH.md`, `implementation_plan.md`, `agent.md`, dan `database/demoData.sql`.
- Konflik target Laravel pada SOT frontend dibahas dan arah Express.js disetujui untuk backend.
- Keputusan tertunda dicatat; bagian yang belum disetujui tidak diimplementasikan.

**Gate:** berhenti dan tunggu approval tertulis sebelum Phase 1.

## Phase 1 — Foundation & DB Pool

**Tujuan:** bootstrap aplikasi Express, konfigurasi aman, pool MySQL, envelope/error middleware, dan health check.

**Rencana:** setup manifest/package scripts, env validation, pool `mysql2/promise`, graceful shutdown, middleware JSON/not-found/error, route `/api/v1/health`, logging minimal. SQL demo hanya diimpor manual pada database lokal yang disiapkan terpisah.

**Acceptance criteria:**
- Server start hanya jika konfigurasi wajib valid; secret tidak disimpan di repository.
- Pool berhasil konek, membatasi koneksi, dan menangani shutdown.
- `GET /api/v1/health` mengembalikan envelope konsisten; koneksi DB gagal menghasilkan status tidak sehat dan respons non-2xx.
- Uji smoke dan test middleware lulus.

**Gate:** tunjukkan perubahan, hasil test, dan keputusan; tunggu approval sebelum Phase 2.

## Phase 2 — Auth & Dashboard

**Tujuan:** autentikasi JWT, otorisasi role awal, profil aktor, dan dashboard berbasis DB.

**Cakupan:** bootstrap akun Owner dengan password hash aman, login/me/logout, revocation token, middleware auth, dashboard stock summary/low-stock/movement. Tidak memakai password pada SQL seed.

**Keputusan Phase 2:** JWT HS256 berlaku 900 detik; `JWT_SECRET` (minimum 32 byte), `JWT_ISSUER`, dan `JWT_AUDIENCE` wajib melalui environment. Bootstrap hanya melalui CLI lokal interaktif dengan password tersembunyi dan hash bcrypt. Dashboard menerima `from`/`to` berpasangan atau menghitung seluruh histori gerakan terkonfirmasi bila rentang tidak dikirim.

**Acceptance criteria:** login valid/invalid teruji, route privat menolak token salah/kadaluarsa/nonaktif, akses role diperiksa, dashboard menghitung stok dari DB, respons error tidak membocorkan rahasia.

**Gate:** berhenti untuk approval Phase 3.

## Phase 3 — Master Data

**Tujuan:** CRUD kategori, pemasok, produk, varian, serta konfigurasi dasar.

**Cakupan:** repository query berparameter; validasi SKU unik, FK, harga, safety stock; pencarian/filter/pagination; aturan arsip vs hapus.

**Keputusan Phase 3:** `DELETE /categories/:id` dan `DELETE /suppliers/:id` menolak penghapusan dengan `409` bila masih direferensikan dan mengarsipkan (`is_active = 0` / `supplier_status = 'inactive'`) bila tidak direferensikan. `DELETE /products/:id` dan `DELETE /variants/:id` selalu melakukan soft-archive (`is_active = 0` / `variant_status = 'inactive'`) tanpa menghapus histori. `PATCH /variants/:id` menolak pembaruan langsung `stock_on_hand` (`422`) dan mengevaluasi ulang `stock_state` saat `safety_stock` berubah. `barcode` bersifat opsional (string kosong dinormalisasi ke `NULL`, unik bila diisi). `PATCH /settings` hanya membuka allowlist `store.name` dan `inventory.timezone`, sementara `inventory.low_stock_operator` dan `inventory.restock_formula` tetap read-only sampai disahkan pada Phase 5.

**Acceptance criteria:** CRUD, validasi, konflik duplikasi, dan relasi diuji; tidak ada penghapusan yang menghilangkan histori.

**Gate:** berhenti untuk approval Phase 4.

## Phase 4 — Stock Transactions & Opname

**Tujuan:** proses barang masuk/keluar dan stock opname konsisten serta atomik.

**Cakupan:** operasi multi-item (bila disetujui), row lock, validasi stok, transaksi InnoDB, mutasi/audit, alert recomputation.

**Keputusan Phase 4:** `POST /stock-transactions` mendukung multi-item untuk `stock_in` dan `stock_out` dengan opsi `confirm` (`false` default membuat `draft`; `true` langsung konfirmasi atomik). Konfirmasi mengunci `product_variants` terurut (`ORDER BY variant_id ASC FOR UPDATE`) untuk mencegah deadlock, menolak stok negatif (`409 INSUFFICIENT_STOCK`), mencatat `stock_before`/`stock_after`, dan menulis notifikasi in-app untuk Owner bila `stock_after <= safety_stock`. `POST /stock-transactions/:id/cancel` (Owner) membatalkan `draft` atau membuat transaksi reversal `stock_adjustment` (`REV-<ref>`) secara atomik tanpa menghapus histori. `POST /stock-opnames/:id/confirm` (Owner) menghitung ulang selisih terhadap stok terkunci, membuat transaksi `stock_adjustment`, dan mengaitkan `adjustment_transaction_item_id`.

**Acceptance criteria:** stok tidak negatif saat request bersamaan; rollback membatalkan seluruh perubahan; idempotensi/duplikasi referensi ditangani; saldo dan histori sejalan.

**Gate:** berhenti untuk approval Phase 5.

## Phase 5 — Restock & Notifications

**Tujuan:** daftar alert, rekomendasi, tindakan Owner, transisi status, dan histori.

**Cakupan:** formula yang sudah disetujui, status suggested/approved/ordered/received/rejected/cancelled, pembatalan/pemulihan, notifikasi in-app.

**Keputusan Phase 5:** Daftar restock menggabungkan `restock_requests` tercatat dan usulan turunan (`suggested`) bagi varian aktif `stock_on_hand <= safety_stock` menggunakan rumus baseline `max(2 * safety_stock - stock_on_hand, safety_stock)` tanpa menulis baris tersembunyi pada `GET`. Setiap transisi (`approve`, `order`, `receive`, `cancel`, `restore`) dicatat ke `restock_request_history`. `order` hanya menandai PO lokal; `receive` otomatis mencatat `stock_in` terkonfirmasi dalam transaksi yang sama. Notifikasi hanya memakai kanal `in_app` terisolasi per user aktif; email/WhatsApp tetap nonaktif. Modul `/api/v1/users` (`PATCH /users/me` serta CRUD Owner dengan status awal `pending_setup`, pencegahan self-lockout, dan soft-deactivate) diimplementasikan sesuai kontrak `API_SPECH.md`.

**Acceptance criteria:** batas `<= safety_stock` teruji, aksi role-gated, transisi invalid ditolak, setiap transisi tercatat. Provider email/WhatsApp tidak diaktifkan tanpa approval terpisah.

**Gate:** berhenti untuk approval Phase 6.

## Phase 6 — History & Reports

**Tujuan:** endpoint mutasi, posisi stok, kebutuhan restock, dan ekspor yang disetujui.

**Cakupan:** filter tanggal dan entitas, pagination, agregasi menggunakan transaksi produksi, format laporan owner-approved.

**Keputusan Phase 6:** `GET /stock-movements` dan seluruh endpoint `GET /reports/{stock,movements,restock}` membaca data transaksi terkonfirmasi dan saldo operasional langsung tanpa menyentuh `demo_movement_metrics`. Default `format=json`; permintaan `format=pdf` atau `format=xlsx` ditolak eksplisit dengan `422 EXPORT_FORMAT_NOT_APPROVED` sampai spesifikasi ekspor file disahkan.

**Acceptance criteria:** nilai laporan dapat direkonsiliasi ke data operasional; fixture `demo_movement_metrics` tidak dipakai di laporan live; ekspor hanya format dan kolom yang disetujui.

**Gate:** berhenti untuk Final Verification.

## Phase 7 — Final Verification

**Tujuan:** pemeriksaan integrasi, regresi, keamanan dasar, dokumentasi, dan kesiapan handoff.

**Checklist:** unit/integration test, uji schema dan seed di DB lokal, validasi authorization, SQL parameterization, concurrency/rollback, pagination/error envelope, health check, build/test frontend bila kontrak frontend berubah (perubahan frontend tetap memerlukan gate sendiri), serta dokumentasi konfigurasi.

**Acceptance criteria:** seluruh test yang disepakati lulus, tidak ada secret/fixture nyata, backlog keputusan tertunda dinyatakan, dan pengguna menyetujui kesiapan tahap berikutnya.

**Gate:** serahkan laporan hasil; jangan deploy atau lanjut fitur tanpa approval.
