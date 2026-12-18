# Spesifikasi REST API Backend

**Status:** Draft kontrak untuk persetujuan Phase 0.  
**Base path:** `/api/v1` · **Media type:** `application/json` · **Stack target:** Express.js + MySQL `mysql2/promise`, tanpa ORM.  
**Skema terkait:** [`../database/demoData.sql`](../database/demoData.sql)

## 1. Konvensi Umum

### Envelope respons

Setiap respons API memakai bentuk:

```json
{
  "success": true,
  "message": "Data berhasil dimuat.",
  "data": {},
  "meta": {}
}
```

- `data` berisi object atau array; untuk respons tanpa body bernilai `null`.
- `meta` selalu ada. Untuk list: `page`, `page_size`, `total`, `total_pages`; selain list `{}`.
- Timestamp respons memakai ISO-8601 dengan timezone yang konsisten. Nominal uang angka decimal numerik; kuantitas unit integer.
- Error memakai envelope sama dengan `success:false`, `data:null`, dan `meta:{ request_id }`.
- Jangan mengirim `password_hash`, token internal, SQL, stack trace, atau rahasia.

### HTTP Status Codes

| Status | Pemakaian |
|---|---|
| `200` | Berhasil membaca/mengubah atau aksi bisnis berhasil |
| `201` | Resource dibuat |
| `204` | Penghapusan berhasil; bila dipakai, body kosong dikecualikan dari envelope |
| `400` | Query/body tidak valid atau transisi bisnis tidak diizinkan |
| `401` | Token tidak ada/tidak valid/kadaluarsa atau kredensial salah |
| `403` | Aktor terautentikasi tidak berhak |
| `404` | Resource tidak ditemukan |
| `409` | Konflik SKU/referensi unik atau konflik stok/status |
| `422` | Payload valid secara sintaks tetapi melanggar aturan domain |
| `429` | Rate limit autentikasi/API |
| `500` | Kesalahan tak terduga; detail internal tidak diekspos |
| `503` | Database/dependensi wajib tidak tersedia; termasuk health DB gagal |

### Auth dan kontrol akses

- Route publik: `GET /api/v1/health`, `POST /api/v1/auth/login`.
- Route lain memerlukan `Authorization: Bearer <JWT access token>`.
- Token memuat `sub`, `jti`, `iss`, `aud`, `iat`, `exp`; validasi signature, issuer, audience, expiry, status user, dan daftar pencabutan.
- Password disimpan sebagai hash adaptif. Akun seed `pending_setup` tidak bisa login sampai credential bootstrap dilakukan aman.
- Phase 2 menggunakan JWT HS256 dengan masa berlaku 900 detik. `JWT_SECRET` wajib minimal 32 byte; `JWT_ISSUER` dan `JWT_AUDIENCE` juga wajib dikonfigurasi melalui environment.
- Default-deny. Tabel endpoint di bawah memakai `Owner`/`Admin` sebagai ringkasan; `Admin` berarti `Admin Gudang`.
- Logout mencabut `jti` sampai expiry, menggunakan tabel `revoked_tokens`.

## 2. Health dan Auth

### `GET /api/v1/health`

Pemeriksaan proses dan koneksi MySQL terbatas waktu. Jika DB tidak tersedia, balas `503` dan `success:false`.

```json
{
  "success": true,
  "message": "API dan database sehat.",
  "data": { "status": "ok", "database": "ok" },
  "meta": {}
}
```

### `POST /auth/login` — publik

Request:

```json
{ "email": "sakila@hijabsakila.id", "password": "<password-yang-dikonfigurasi>" }
```

Respons `200`:

```json
{
  "success": true,
  "message": "Autentikasi berhasil.",
  "data": {
    "access_token": "<jwt>",
    "token_type": "Bearer",
    "expires_in": 900,
    "user": { "user_id": 1, "full_name": "Sakila Putri", "email": "sakila@hijabsakila.id", "role_name": "Owner" }
  },
  "meta": {}
}
```

Email/password salah memberikan `401` dengan pesan generik. Akun seed belum aktif login karena `password_hash` null dan `account_status=pending_setup`.

Bootstrap Owner dilakukan secara manual pada backend lokal setelah schema dan seed demo disiapkan:

- Jalankan `npm run bootstrap:owner` dari folder `backend/` dengan environment DB yang menunjuk ke database lokal/demo.
- Perintah meminta password melalui input terminal tersembunyi, menerapkan hash bcrypt, lalu dalam satu transaksi mengaktifkan tepat satu akun Owner `pending_setup` dengan `password_hash` null.
- Password harus minimal 12 karakter dan maksimal 72 byte. Tidak ada endpoint bootstrap publik dan password tidak disimpan di SQL seed atau dicetak ke log.

### Auth lainnya

| Method & path | Akses | Hasil |
|---|---|---|
| `GET /auth/me` | User aktif | Profil aktor dari token |
| `POST /auth/logout` | User aktif | Cabut token saat ini; selanjutnya token menghasilkan `401` |

### `GET /dashboard/summary`

Memerlukan token Owner atau Admin Gudang. Query `from` dan `to` harus diberikan bersama dalam format `YYYY-MM-DD`; rentang terbalik/tanggal tidak valid ditolak `400`. Jika keduanya tidak diberikan, gerakan mencakup seluruh histori transaksi terkonfirmasi. Data inventaris, varian stok rendah, dan gerakan dihitung dari tabel operasional; fixture `demo_movement_metrics` tidak digunakan. `movement.daily` mengelompokkan kuantitas `stock_in` dan `stock_out` per hari.

## 3. Endpoint Inventory dan Hak Akses

Semua daftar mendukung `page` (default 1), `page_size` (default 20, maksimum 100), `sort_by` (allowlist), dan `sort_dir=asc|desc` (default sesuai resource). Filter yang tersedia:

| Resource | Method & path | Hak akses | Filter utama |
|---|---|---|---|
| Dashboard | `GET /dashboard/summary` | Owner, Admin | `from`, `to` |
| Kategori | `GET /categories` | Owner, Admin | `q`, `is_active` |
|  | `POST /categories` | Owner | — |
|  | `GET /categories/{category_id}` | Owner, Admin | — |
|  | `PATCH /categories/{category_id}` | Owner | — |
|  | `DELETE /categories/{category_id}` | Owner | Konflik bila masih dipakai |
| Pemasok | `GET /suppliers` | Owner, Admin | `q`, `supplier_status`, `category_label` |
|  | `POST /suppliers` | Owner, Admin | — |
|  | `GET /suppliers/{supplier_id}` | Owner, Admin | — |
|  | `PATCH /suppliers/{supplier_id}` | Owner, Admin | — |
|  | `DELETE /suppliers/{supplier_id}` | Owner | Konflik bila masih direferensikan |
| Produk | `GET /products` | Owner, Admin | `q`, `category_id`, `stock_state=low|safe`, `is_active` |
|  | `POST /products` | Owner, Admin | Dapat menyertakan `variants` |
|  | `GET /products/{product_id}` | Owner, Admin | — |
|  | `PATCH /products/{product_id}` | Owner, Admin | — |
|  | `DELETE /products/{product_id}` | Owner | Arsip/nonaktif; tidak hapus histori |
| Varian | `GET /variants` | Owner, Admin | `q`, `category_id`, `supplier_id`, `stock_state`, `variant_status` |
|  | `POST /products/{product_id}/variants` | Owner, Admin | — |
|  | `GET /variants/{variant_id}` | Owner, Admin | — |
|  | `PATCH /variants/{variant_id}` | Owner, Admin | Perubahan safety stock evaluasi ulang alert |
|  | `DELETE /variants/{variant_id}` | Owner | Arsip/nonaktif; tidak hapus histori |
| Profil/Pengguna | `PATCH /users/me` | User aktif | Profil sendiri |
|  | `GET /users` | Owner | `q`, `role_name`, `account_status` |
|  | `POST /users` | Owner | Akun dibuat `pending_setup` |
|  | `GET /users/{user_id}` | Owner | — |
|  | `PATCH /users/{user_id}` | Owner | Peran/status/nama; aturan self-lockout dicegah |
|  | `DELETE /users/{user_id}` | Owner | Nonaktifkan, bukan hard delete |
| Transaksi stok | `GET /stock-transactions` | Owner, Admin | `transaction_type`, `variant_id`, `sku`, `performed_by`, `from`, `to`, `reference_code` |
|  | `POST /stock-transactions` | Owner, Admin | Draft atau langsung konfirmasi sesuai keputusan Phase 0 |
|  | `GET /stock-transactions/{transaction_id}` | Owner, Admin | — |
|  | `POST /stock-transactions/{transaction_id}/confirm` | Owner, Admin | Konfirmasi atomik |
|  | `POST /stock-transactions/{transaction_id}/cancel` | Owner | Hanya jika aturan pembatalan disetujui; reversal tercatat, bukan hapus |
| Opname | `GET /stock-opnames` | Owner, Admin | `opname_status`, `from`, `to`, `performed_by` |
|  | `POST /stock-opnames` | Owner, Admin | Buat sesi dan item hitung |
|  | `GET /stock-opnames/{opname_id}` | Owner, Admin | — |
|  | `PATCH /stock-opnames/{opname_id}` | Owner, Admin | Ubah draft saja |
|  | `POST /stock-opnames/{opname_id}/confirm` | Owner | Adjustment + audit dalam transaksi SQL |
| Restock | `GET /restock-requests` | Owner, Admin | `request_status`, `priority`, `sku`, `supplier_id` |
|  | `POST /restock-requests` | Owner | Buat/simpan usulan |
|  | `GET /restock-requests/{restock_request_id}` | Owner, Admin | — |
|  | `POST /restock-requests/{restock_request_id}/approve` | Owner | Setujui |
|  | `POST /restock-requests/{restock_request_id}/order` | Owner | Tandai PO lokal terbit, tanpa transaksi eksternal |
|  | `POST /restock-requests/{restock_request_id}/receive` | Owner, Admin | Penerimaan terkait harus tercatat sebagai stock-in; aturan final perlu approval |
|  | `POST /restock-requests/{restock_request_id}/cancel` | Owner | Wajib alasan |
|  | `POST /restock-requests/{restock_request_id}/restore` | Owner | Pulihkan usulan yang dibatalkan bila disetujui |
|  | `GET /restock-requests/{restock_request_id}/history` | Owner, Admin | Histori transisi |
| Mutasi | `GET /stock-movements` | Owner, Admin | Filter transaksi yang sama; kronologis |
| Notifikasi | `GET /notifications` | User aktif | `delivery_status`, `page` |
|  | `PATCH /notifications/{notification_id}/read` | Pemilik notifikasi | Tandai terbaca |
| Pengaturan | `GET /settings` | Owner | — |
|  | `PATCH /settings` | Owner | Hanya field allowlist |
| Laporan | `GET /reports/stock` | Owner | `category_id`, `supplier_id`, `stock_state`, `format=json|pdf|xlsx` |
|  | `GET /reports/movements` | Owner | `from`, `to`, `transaction_type`, `variant_id`, `performed_by`, `format` |
|  | `GET /reports/restock` | Owner | `request_status`, `supplier_id`, `priority`, `format` |

PDF/XLSX merupakan target SOT, bukan jaminan tersedia pada Phase 1. Format, isi, dan implementasinya menunggu approval. `format=json` mengembalikan envelope; ekspor file yang disetujui menggunakan content type file dan nama file aman.

## 4. Bentuk Data dan Contoh CRUD

### Produk dan varian

Contoh `GET /variants?stock_state=low&page=1&page_size=20` (data seed):

```json
{
  "success": true,
  "message": "Daftar varian berhasil dimuat.",
  "data": [
    { "variant_id": 2, "product_id": 2, "product_name": "Ceruty Babydoll", "sku": "SKL-CT-PM-BLK", "material_name": "Ceruty", "model_name": "Pashmina", "color_or_motif": "Hitam", "size_label": "180 × 75 cm", "stock_on_hand": 8, "safety_stock": 15, "unit_price": 32000, "category": { "category_id": 2, "category_name": "Premium" }, "preferred_supplier": { "supplier_id": 2, "supplier_name": "Hijab Supply Bogor" } },
    { "variant_id": 3, "product_id": 3, "product_name": "Jersey Premium", "sku": "SKL-JR-IN-OLV", "material_name": "Jersey", "model_name": "Instan", "color_or_motif": "Olive", "size_label": "All size", "stock_on_hand": 6, "safety_stock": 12, "unit_price": 35000, "category": { "category_id": 3, "category_name": "Instant" }, "preferred_supplier": { "supplier_id": 1, "supplier_name": "CV Berkah Textile" } },
    { "variant_id": 5, "product_id": 5, "product_name": "Voal Ultrafine", "sku": "SKL-VL-PM-MOC", "material_name": "Voal", "model_name": "Pashmina", "color_or_motif": "Mocca", "size_label": "180 × 75 cm", "stock_on_hand": 14, "safety_stock": 15, "unit_price": 30000, "category": { "category_id": 2, "category_name": "Premium" }, "preferred_supplier": { "supplier_id": 2, "supplier_name": "Hijab Supply Bogor" } }
  ],
  "meta": { "page": 1, "page_size": 20, "total": 3, "total_pages": 1 }
}
```

Contoh `POST /products/1/variants`:

```json
{
  "sku": "SKL-VL-SQ-CRM-NEW",
  "category_id": 1,
  "preferred_supplier_id": 1,
  "material_name": "Voal",
  "model_name": "Segi empat",
  "color_or_motif": "Dusty Rose",
  "size_label": "115 × 115 cm",
  "stock_on_hand": 0,
  "safety_stock": 10,
  "unit_price": 28000
}
```

`PATCH /variants/{variant_id}` menerima subset field yang sama kecuali saldo; stok hanya berubah melalui transaksi masuk/keluar/opname. Contoh sukses `POST` mengembalikan `201` dan object varian tersimpan dengan nama field sama. `POST /products` menerima `{ "product_name": "...", "description": "...", "variants": [ ... ] }`; create/update kategori memakai `{ "category_name": "...", "description": "...", "is_active": true }`; pemasok memakai `{ "supplier_name": "...", "phone": "...", "email": "...", "address": "...", "supplier_status": "active", "categories": ["Voal"] }`.

### Pemasok dan kategori

List/detail memakai envelope umum. `PATCH` hanya mengubah field yang diberikan; `DELETE` mengarsipkan bila mempunyai referensi atau mengembalikan `409` sesuai keputusan arsip. Tidak ada hard-delete yang menghapus histori inventaris.

## 5. Proses Bisnis dan Histori

### Membuat barang masuk

`POST /stock-transactions`:

```json
{
  "transaction_type": "stock_in",
  "reference_code": "INV-2026-0101",
  "supplier_id": 1,
  "occurred_at": "2026-12-04T10:00:00+07:00",
  "notes": "Penerimaan stok",
  "items": [{ "variant_id": 1, "quantity": 10, "unit_price": 28000 }]
}
```

Respons `201` (bila endpoint langsung mengonfirmasi, kontrak sementara):

```json
{
  "success": true,
  "message": "Barang masuk berhasil dicatat.",
  "data": {
    "transaction_id": 6,
    "transaction_type": "stock_in",
    "reference_code": "INV-2026-0101",
    "transaction_status": "confirmed",
    "performed_by": 1,
    "items": [{ "variant_id": 1, "sku": "SKL-VL-SQ-CRM", "quantity": 10, "stock_before": 42, "stock_after": 52 }]
  },
  "meta": {}
}
```

### Barang keluar

Payload sama dengan barang masuk, `transaction_type:"stock_out"`, `supplier_id` tidak diperlukan. Jika kuantitas melebihi saldo, hasil `409`/`422` sesuai kontrak final; tidak ada perubahan stok atau item parsial. Kuantitas harus integer positif.

### Stock opname

`POST /stock-opnames` menerima `{ "reference_code":"SO-010", "occurred_at":"2026-12-04T10:00:00+07:00", "notes":"...", "items":[{"variant_id":3,"physical_quantity":5,"reason":"Hitung ulang"}] }`. Simpan saldo sistem ketika sesi dikonfirmasi/stock dikunci. `POST /stock-opnames/{id}/confirm` membuat adjustment bertanda tangan dan item mutasi untuk selisih tidak nol dalam satu transaksi. Contoh histori seed:

```json
{
  "opname_id": 1,
  "reference_code": "SO-009",
  "opname_status": "confirmed",
  "items": [{ "sku": "SKL-JR-IN-OLV", "system_quantity": 8, "physical_quantity": 6, "difference_value": -2, "reason": "Selisih hitung fisik berkurang" }]
}
```

### Restock

List default menampilkan varian dengan `stock_on_hand <= safety_stock`. Bila belum ada baris request, server menyusun status `suggested` secara turunan dengan rekomendasi baseline `max(2 * safety_stock - stock_on_hand, safety_stock)`; tidak menulis notifikasi atau request tersembunyi.

Contoh response item untuk varian seed `SKL-CT-PM-BLK`:

```json
{
  "success": true,
  "message": "Daftar kebutuhan restock berhasil dimuat.",
  "data": [{
    "variant_id": 2,
    "sku": "SKL-CT-PM-BLK",
    "stock_on_hand": 8,
    "safety_stock": 15,
    "recommended_quantity": 22,
    "supplier_id": 2,
    "priority": "medium",
    "request_status": "suggested"
  }],
  "meta": { "page": 1, "page_size": 20, "total": 3, "total_pages": 1 }
}
```

`POST /restock-requests` menerima `{ "variant_id":2, "supplier_id":2, "recommended_quantity":22 }`. Aksi approval, order, receive, cancel (dengan `{ "reason":"..." }`) dan restore membuat histori. Status `ordered` menandai PO lokal saja; tidak mengirim PO ke supplier.

### Mutasi stok

`GET /stock-movements` menggabungkan item transaksi terkonfirmasi dengan header, SKU, nama produk, petugas, referensi, waktu, dan catatan; urutan default `occurred_at DESC`. Contoh row seed:

```json
{
  "transaction_id": 1,
  "occurred_at": "2026-10-23T14:32:00+07:00",
  "transaction_type": "stock_in",
  "product_name": "Voal Premium",
  "sku": "SKL-VL-SQ-CRM",
  "quantity": 24,
  "stock_delta": 24,
  "performed_by_name": "Sakila Putri",
  "reference_code": "INV-1024",
  "notes": "Penerimaan stok harian"
}
```

## 6. Dashboard, Settings, Notifications, Reports

### Dashboard

`GET /dashboard/summary?from=2026-12-01&to=2026-12-04` merespons `data` berupa:

```json
{
  "inventory": { "total_units": 153, "variant_count": 6, "low_stock_variant_count": 3, "inventory_value": 3934000 },
  "movement": { "inbound_quantity": 0, "outbound_quantity": 0, "daily": [] },
  "low_stock": [{ "sku": "SKL-CT-PM-BLK", "stock_on_hand": 8, "safety_stock": 15 }]
}
```

Contoh agregat inventaris adalah hasil langsung enam saldo dan harga seed. Gerakan rentang Desember kosong karena fixture transaksi hanya berisi Oktober. Endpoint produksi mengagregasi transaksi operasional; data chart dummy tersedia terpisah hanya saat mode demo.

### Settings dan notifications

- `GET /settings` hanya mengembalikan setting allowlisted (`store.name`, `inventory.timezone`, `inventory.low_stock_operator`, `inventory.restock_formula`), tanpa secret. `PATCH /settings` pada Phase 3 menerima pasangan setting editable yang disetujui (`store.name` dan `inventory.timezone` IANA), memvalidasi tipe, mencatat `updated_by`, dan menolak kunci read-only/tidak dikenali dengan `422`.
- `GET /notifications` hanya menampilkan notifikasi user aktif. `PATCH /notifications/{id}/read` hanya mengubah milik user tersebut.
- Belum ada route untuk mengirim email atau WhatsApp.

### Laporan

Ketiga endpoint report menerima rentang tanggal dan filter yang relevan. Default `format=json`; PDF/XLSX hanya bila implementasinya telah disetujui. Contoh `GET /reports/stock?stock_state=low`:

```json
{
  "success": true,
  "message": "Laporan stok berhasil dibuat.",
  "data": {
    "rows": [
      { "sku": "SKL-CT-PM-BLK", "product_name": "Ceruty Babydoll", "stock_on_hand": 8, "safety_stock": 15, "stock_state": "low", "unit_price": 32000, "inventory_value": 256000 },
      { "sku": "SKL-JR-IN-OLV", "product_name": "Jersey Premium", "stock_on_hand": 6, "safety_stock": 12, "stock_state": "low", "unit_price": 35000, "inventory_value": 210000 },
      { "sku": "SKL-VL-PM-MOC", "product_name": "Voal Ultrafine", "stock_on_hand": 14, "safety_stock": 15, "stock_state": "low", "unit_price": 30000, "inventory_value": 420000 }
    ],
    "totals": { "variant_count": 3, "unit_count": 28, "inventory_value": 886000 }
  },
  "meta": {}
}
```

## 7. Error Envelope

Contoh validasi stok tidak cukup:

```json
{
  "success": false,
  "message": "Stok tidak mencukupi untuk transaksi.",
  "data": null,
  "meta": { "request_id": "req_demo_001", "code": "INSUFFICIENT_STOCK" }
}
```

Semua SQL menggunakan parameter binding; kolom sorting dipilih dari allowlist. Transaksi stok/adjustment dan log status harus atomic. Error duplicate key dipetakan `409`, validasi domain `422`, dan error internal generik `500`.

## 8. Konsistensi Data

- Fixture SQL memuat 6 varian, 3 supplier, 3 kategori, 5 sample movement dan 17 titik grafik.
- Saldo saat ini seeded tepat sesuai enam nilai `initialProducts`; riwayat mutasi dan metrik chart bersifat fixture parsial dan tidak digunakan untuk merekonstruksi saldo.
- SKU pada request, mutation, opname, dashboard, dan laporan wajib identik dengan SQL.
- Daftar restock seeded memiliki 3 varian rendah (`SKL-CT-PM-BLK`, `SKL-JR-IN-OLV`, `SKL-VL-PM-MOC`); rekomendasi masing-masing 22, 18, dan 16.
