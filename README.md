# POS Kasir — Aplikasi Desktop (Tauri)

Aplikasi kasir/POS untuk satu toko: **offline, local-first, native Windows**.
Dibungkus dengan **Tauri 2** (Rust + WebView) dengan frontend **React + TypeScript + Vite + Tailwind** dan database **SQLite**.

## Menjalankan

```bash
npm install
npm run dev          # frontend saja di browser (pakai data mock in-memory)
npm run tauri:dev    # aplikasi desktop sungguhan (SQLite persisten)
npm run tauri:build  # installer .msi / .exe (release)
```

> **Catatan build (mesin ini):** ada >1 instalasi Visual Studio dan Rust bisa salah
> memilih toolset yang tidak lengkap. Script `tauri:dev` / `tauri:build` memakai
> [`scripts/with-msvc.mjs`](scripts/with-msvc.mjs) yang otomatis memilih VS Build
> Tools 2022 (lengkap) via `vswhere` + `vcvars64`. **Selalu pakai `tauri:dev`/`tauri:build`**,
> bukan `tauri` langsung.

**Login demo:** owner / `1234` · admin / `1111` · kasir / `0000`.

## Arsitektur (berlapis)

Aturan ketergantungan: lapisan atas boleh mengimpor lapisan di bawahnya, tidak sebaliknya.

```
src/
  domain/      Entitas & aturan bisnis MURNI (tanpa IO/framework)
               types, cart (hitung total), format, receipt, report, seed-data
  data/        Akses data: port `Repo` + implementasi
               repo (port + getRepo), mock-repo (browser), sqlite-repo (Tauri)
  services/    Layanan lintas-fitur yang menyentuh IO
               pin (hash PBKDF2), printing (kirim ESC/POS via command Rust)
  app/         Kerangka aplikasi: AuthProvider, Protected (guard rute per peran)
  components/  Komponen UI bersama (Overlay, Field, Input, DialogButtons, …)
  hooks/       Hook bersama (useAsyncData)
  features/    Presentasi per fitur (home, pos, produk, laporan, pengaturan, auth)
  main.tsx     Composition root (router + provider)

src-tauri/     Shell Tauri (Rust): plugin SQLite + migrasi, command print_receipt
```

### Prinsip kunci

- **UI bergantung pada antarmuka `Repo`, bukan implementasinya.** `getRepo()`
  memilih SQLite saat di Tauri, mock in-memory saat di browser — UI tak berubah.
- **Logika bisnis murni** (perhitungan keranjang, agregasi laporan, format) hidup di
  `domain/` dan dipakai ulang oleh semua implementasi repo → tidak ada duplikasi.
- **Stok dilacak lewat ledger** (`StockMovement`), bukan satu angka yang ditimpa.
- **Uang = Integer Rupiah**; tanggal = string ISO.

## Menambah fitur / modul baru

1. Butuh data baru? Tambahkan method di antarmuka `Repo` ([`src/data/repo.ts`](src/data/repo.ts)),
   lalu implementasikan di **mock-repo** dan **sqlite-repo**.
2. Perlu kolom/tabel baru? Tambahkan file migrasi di `src-tauri/migrations/` (mis.
   `0002_xxx.sql`) dan daftarkan di [`src-tauri/src/lib.rs`](src-tauri/src/lib.rs).
3. Logika perhitungan → taruh di `domain/` sebagai fungsi murni (mudah diuji).
4. Layar baru → `src/features/<nama>/`, daftarkan rute di `main.tsx` (bungkus
   `<Protected>` bila perlu batasan peran).
