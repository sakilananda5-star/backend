# Backend Agent Contract — Toko Hijab Sakila

## Project Identity

Membangun backend REST API untuk Sistem Informasi Manajemen Persediaan Barang Kerudung Toko Hijab Sakila. Backend yang disetujui untuk dokumen ini: Express.js + MySQL 8+ melalui `mysql2/promise`, JavaScript, tanpa ORM. Frontend React/Vite tetap terpisah.

## Urutan Prioritas Source of Truth

1. Persetujuan dan keputusan eksplisit pengguna terbaru.
2. `sot_backend/docs/prd.md` untuk tujuan, lingkup, istilah, dan aturan domain backend.
3. `sot_backend/docs/API_SPECH.md` untuk endpoint, nama field, envelope, dan HTTP behavior.
4. `sot_backend/database/demoData.sql` untuk schema dan fixture dummy.
5. `sot_backend/docs/implementation_plan.md` untuk phase order dan approval gate.
6. `AGENTS.md`, `docs/SOT.md`, `docs/UI-GUIDELINE.md`, serta frontend sumber untuk konteks dan kontrak UI.

Pengguna telah menyetujui Express.js + MySQL untuk artefak backend ini. `docs/SOT.md` frontend masih menyebut Laravel dan belum diubah; sebelum implementasi kode, minta keputusan untuk menyelaraskan dokumen tersebut. Approval stack untuk dokumen tidak dengan sendirinya mengizinkan perubahan frontend atau implementasi kode/backend di luar phase yang disetujui.

## Aturan Wajib

- Kerjakan hanya satu phase pada satu waktu. Sebelum phase baru, laporkan tujuan, file yang akan berubah, dan acceptance criteria; tunggu approval eksplisit.
- Berhenti setelah menyelesaikan setiap phase dan tunggu persetujuan pengguna sebelum melanjutkan.
- Phase 0 harus menyetujui SOT dan keputusan tertunda sebelum penulisan backend.
- Gunakan `mysql2/promise`; pisahkan dengan tegas `repositories/` (SQL), `services/` (aturan domain/transaksi), `controllers/` (HTTP), dan `routes/` (pemetaan endpoint).
- Semua SQL memakai placeholder parameter. Untuk identifier atau `ORDER BY` dinamis gunakan allowlist.
- Mutasi stok dan log terkait harus memakai transaksi SQL, row lock yang sesuai, validasi stok non-negatif, rollback saat gagal, dan histori yang tidak dihapus.
- Pakai response envelope `{ success, message, data, meta }` dan error handler pusat; jangan menyamarkan kegagalan sebagai sukses.
- Validasi body, query, autentikasi, status akun, dan hak akses secara eksplisit; default-deny untuk route privat.
- Gunakan konfigurasi environment untuk credential/secret; sertakan `.env.example` tanpa nilai rahasia.
- Perlakukan semua nilai di `demoData.sql` sebagai dummy. Seed Owner tidak memiliki password; jangan mengarang/menambahkan kredensial yang berfungsi.
- Update dokumentasi yang terdampak, jalankan test/build yang relevan, dan laporkan keterbatasan/keputusan terbuka.

## Larangan Keras

- Dilarang memakai ORM atau query builder yang menyembunyikan SQL.
- Dilarang memakai string concatenation/interpolasi untuk membentuk SQL dari input. Parameter binding wajib.
- Dilarang menaruh query SQL di route, controller, atau middleware.
- Dilarang menulis password/token/secret ke repository atau mengembalikan credential/hash pada API.
- Dilarang membuat transaksi produksi, mengirim email/WhatsApp/PO eksternal, atau menggunakan data operasional nyata tanpa persetujuan dan konfigurasi yang disahkan.
- Dilarang menerapkan formula restock, status, role, ekspor, atau perubahan schema yang belum disetujui sebagai keputusan final.
- Dilarang mengimplementasikan phase selanjutnya secara otomatis, walaupun phase saat ini selesai atau test lulus.
- Dilarang menyatakan API siap produksi berdasarkan keberhasilan build saja.
