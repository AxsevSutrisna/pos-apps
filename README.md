# POS Kasir — Aplikasi Desktop Point of Sale

Aplikasi **kasir / Point of Sale (POS)** untuk satu toko: **offline, local-first, native Windows**.
Dibangun dengan **Tauri 2** (inti Rust + WebView) dengan frontend **React + TypeScript + Vite + Tailwind**,
menyimpan data di **SQLite** lokal, dan mencetak ke **printer thermal ESC/POS**.

> **Status:** v1 lengkap & berjalan (Windows, satu PC). Login demo: `owner`/`1234` · `admin`/`1111` · `kasir`/`0000`.

---

## Daftar Isi
1. [Fitur](#fitur)
2. [Modul](#modul)
3. [Tech Stack](#tech-stack)
4. [Infrastruktur Proyek](#infrastruktur-proyek)
5. [Struktur Proyek](#struktur-proyek)
6. [Model Data](#model-data)
7. [Menjalankan & Build](#menjalankan--build)
8. [Menambah Fitur Baru](#menambah-fitur-baru)
9. [Roadmap](#roadmap)

---

## Fitur

### 🔐 Autentikasi & Hak Akses (RBAC)
- Login cepat dengan **PIN** (keypad angka, ramah layar sentuh).
- Tiga peran: **Owner**, **Admin**, **Kasir**.
- **Guard rute per peran** — menu & halaman dibatasi otomatis sesuai peran.
- **Sesi persisten** (tetap login setelah aplikasi ditutup/dibuka).
- PIN disimpan sebagai **hash PBKDF2** (bukan teks mentah).

| Rute | Owner | Admin | Kasir |
|---|:-:|:-:|:-:|
| Kasir / POS | ✅ | ✅ | ✅ |
| Produk & Stok | ✅ | ✅ | — |
| Laporan | ✅ | ✅ | — |
| Pengaturan | ✅ | — | — |

### 🧾 Kasir / POS
- **Scan barcode** (scanner USB/HID yang bekerja seperti keyboard) atau **cari produk** by nama/SKU.
- **Keranjang**: tambah item, ubah kuantitas (+/−), hapus otomatis saat qty 0.
- Hitung **subtotal, diskon, pajak, total** real-time (uang = Integer Rupiah).
- **Pembayaran**: Tunai (hitung kembalian + tombol uang pas & denominasi cepat), QRIS, Kartu.
- **Simpan transaksi** → nomor nota harian otomatis `INV-YYYYMMDD-####`.
- **Pratinjau struk** di layar + **cetak thermal otomatis** (bila printer dikonfigurasi) + **buka laci kas**.
- **Stok berkurang otomatis** lewat ledger saat transaksi tersimpan.

### 📦 Produk & Stok
- Daftar produk dengan **stok real-time** (dihitung dari ledger, bukan angka statis).
- **Pencarian** cepat: nama / SKU / barcode / kategori.
- **Badge stok**: merah (habis), kuning (menipis ≤5), hijau (aman).
- Ringkasan **nilai stok (modal)**.
- **Tambah produk**: kategori, SKU, barcode, satuan, harga beli/jual, stok awal — dengan validasi SKU/barcode unik.
- **Sesuaikan / opname stok** → dibukukan sebagai mutasi `ADJUSTMENT` (jejak audit).

### 📊 Laporan
- Rentang waktu: **Hari ini / 7 hari / 30 hari**.
- **Stat tiles**: Penjualan, Jumlah transaksi, Item terjual, Estimasi laba kotor.
- **Grafik penjualan harian** (bar chart ber-baseline, tooltip nilai).
- **Produk terlaris** (bar horizontal, top 5).
- **Rekap metode pembayaran** (jumlah transaksi, nominal, persentase).
- **Transaksi terbaru**.

### ⚙️ Pengaturan
- **Info toko** (nama, alamat, telepon) → tampil di kepala struk.
- **Printer thermal**: IP/host, port (default 9100), tipe (EPSON/STAR), opsi buka laci kas.
- Tombol **Uji cetak**.

### 🗄️ Lintas-fitur
- **Offline penuh** — tidak butuh internet/server.
- **Data persisten** di SQLite lokal.
- **Seed data demo otomatis** (produk, kategori, pengguna, setting) saat database kosong.
- Stok dilacak via **ledger** (`StockMovement`) sehingga setiap perubahan punya jejak.

---

## Modul

Setiap modul = satu folder di `src/features/`, memakai lapisan `domain`/`data`/`services` di bawahnya.

| Modul | Folder | Ringkas |
|---|---|---|
| Autentikasi | `features/auth` + `app/` | Login PIN, sesi, guard peran |
| Beranda / Dashboard | `features/home` | Navigasi modul sesuai peran |
| Kasir / POS | `features/pos` | Transaksi penjualan + cetak struk |
| Produk & Stok | `features/produk` | Katalog + inventori + opname |
| Laporan | `features/laporan` | Rekap penjualan & performa |
| Pengaturan | `features/pengaturan` | Konfigurasi toko & printer |

---

## Tech Stack

| Lapisan | Teknologi | Catatan |
|---|---|---|
| **Shell desktop** | **Tauri 2** | Inti Rust + WebView2 (Windows); ukuran kecil, hemat RAM |
| **Bahasa** | **TypeScript** (frontend), **Rust** (core) | Rust seminimal mungkin (DB, printer) |
| **UI** | **React 18** + **Vite** + **Tailwind CSS** | SPA; `HashRouter` (aman di protokol Tauri) |
| **Routing** | **react-router-dom 6** | HashRouter + route guard |
| **Database** | **SQLite** via **`@tauri-apps/plugin-sql`** | File lokal `pos.db`, migrasi otomatis |
| **Keamanan PIN** | **Web Crypto PBKDF2-SHA256** | Hash PIN (100k iterasi) |
| **Cetak struk** | **ESC/POS over TCP** | Encoder byte di TS → command Rust `print_receipt` (soket) |
| **Installer** | **Tauri bundler** | `.msi` (WiX) & `.exe` (NSIS) |
| **Build tool** | **tsc + Vite** (frontend), **Cargo** (Rust) | |

**Dependensi utama** (lihat `package.json` & `src-tauri/Cargo.toml`):
`react`, `react-dom`, `react-router-dom`, `@tauri-apps/api`, `@tauri-apps/plugin-sql`;
`tauri`, `tauri-plugin-sql` (fitur `sqlite`), `tauri-plugin-log`.

---

## Infrastruktur Proyek

Aplikasi berjalan **sepenuhnya di satu PC Windows**, tanpa server & tanpa internet.

```
┌──────────────── Aplikasi Tauri (.exe) ─────────────────┐
│  WebView2  →  React UI (TypeScript + Tailwind)          │
│       │  invoke('print_receipt')      ↑ panggil command │
│  Inti Rust                                              │
│   • SQLite (pos.db) via tauri-plugin-sql + migrasi      │
│   • Command print_receipt → kirim byte ESC/POS          │
└─────────────────────────────────────────────────────────┘
        │ DB: %APPDATA%\com.poskasir.app\pos.db
        │ Printer thermal jaringan  ── TCP :9100 ──►
```

- **Database**: file `pos.db` di folder data aplikasi; **migrasi skema dijalankan otomatis** oleh
  `tauri-plugin-sql` saat aplikasi start (lihat `src-tauri/migrations/0001_init.sql`).
- **Cetak**: frontend menyusun byte **ESC/POS** (`domain/receipt.ts`), lalu memanggil command Rust
  `print_receipt(host, port, data)` yang membuka soket TCP ke printer jaringan + membuka laci kas.
- **Dua mode runtime** (dipilih otomatis oleh `getRepo()`):
  - **Desktop (Tauri)** → `SqliteRepo` (data persisten).
  - **Browser (`npm run dev`)** → `MockRepo` in-memory (untuk pengembangan UI cepat).
- **Toolchain build (Windows)**: Rust `stable-msvc` + **Visual Studio 2022 Build Tools** (C++).
  Script `tauri:dev`/`tauri:build` memakai `scripts/with-msvc.mjs` untuk memilih toolset C++ yang
  benar secara otomatis.
- **Distribusi**: installer `.msi`/`.exe` dari `tauri build` (di `src-tauri/target/release/bundle/`).

---

## Struktur Proyek

Arsitektur **berlapis (clean architecture)**. Aturan ketergantungan: lapisan atas boleh mengimpor
lapisan di bawahnya, **tidak sebaliknya**.

```
pos-kasir/
├─ src/                         # Frontend (React + TypeScript)
│  ├─ domain/                   # ENTITAS & LOGIKA MURNI (tanpa IO/framework)
│  │  ├─ types.ts               #   tipe domain (Product, Sale, User, …)
│  │  ├─ cart.ts                #   hitung total keranjang (pure)
│  │  ├─ format.ts              #   format Rupiah & nomor nota
│  │  ├─ receipt.ts             #   susun teks struk + encoder ESC/POS
│  │  ├─ report.ts              #   buildSalesReport() agregasi laporan (pure)
│  │  └─ seed-data.ts           #   data demo (katalog, DEMO_USERS, store)
│  ├─ data/                     # AKSES DATA
│  │  ├─ repo.ts                #   port `Repo` + getRepo() + input types
│  │  ├─ mock-repo.ts           #   implementasi in-memory (browser dev)
│  │  └─ sqlite-repo.ts         #   implementasi SQLite (Tauri)
│  ├─ services/                 # LAYANAN LINTAS-FITUR (menyentuh IO)
│  │  ├─ pin.ts                 #   hash/verifikasi PIN (PBKDF2)
│  │  └─ printing.ts            #   printReceipt → invoke command Rust
│  ├─ app/                      # KERANGKA APLIKASI
│  │  ├─ auth.tsx               #   AuthProvider + useAuth (sesi)
│  │  └─ Protected.tsx          #   guard rute per peran
│  ├─ components/               # KOMPONEN UI BERSAMA
│  │  ├─ Overlay, Field, Input, DialogButtons, StockBadge, SummaryRow
│  │  └─ index.ts               #   barrel export
│  ├─ hooks/
│  │  └─ useAsyncData.ts        #   hook pemuatan data async
│  ├─ features/                 # PRESENTASI PER FITUR
│  │  ├─ auth/      LoginPage
│  │  ├─ home/      Dashboard
│  │  ├─ pos/       KasirPage
│  │  ├─ produk/    ProdukPage
│  │  ├─ laporan/   LaporanPage
│  │  └─ pengaturan/PengaturanPage
│  ├─ index.css                 # Tailwind entry
│  └─ main.tsx                  # composition root (router + provider)
│
├─ src-tauri/                   # Shell desktop (Rust)
│  ├─ src/
│  │  ├─ lib.rs                 #   setup Tauri + plugin SQLite + migrasi + handler
│  │  └─ printer.rs             #   command print_receipt (TCP ESC/POS)
│  ├─ migrations/0001_init.sql  #   skema database awal (9 tabel)
│  ├─ capabilities/default.json #   izin (akses SQLite)
│  ├─ tauri.conf.json           #   konfigurasi app (identifier, window, bundle)
│  └─ Cargo.toml                #   dependensi Rust
│
├─ scripts/with-msvc.mjs        # pembungkus build: pilih toolset MSVC C++ yang benar
├─ index.html                   # entry Vite
├─ vite.config.ts · tailwind.config.ts · tsconfig.json · postcss.config.mjs
└─ package.json
```

### Prinsip kunci
- **UI bergantung pada antarmuka `Repo`, bukan implementasinya.** `getRepo()` memilih SQLite
  (Tauri) atau mock (browser) — kode UI tak berubah.
- **Logika bisnis murni** (keranjang, agregasi laporan, format) hidup di `domain/` dan dipakai ulang
  semua implementasi repo → tidak ada duplikasi, mudah diuji.
- **Komponen UI bersama** di `components/` → tidak ada duplikasi form/dialog antar-halaman.

---

## Model Data

Disimpan di SQLite (lihat `src-tauri/migrations/0001_init.sql`). Uang = `INTEGER` Rupiah, tanggal = teks ISO.

| Entitas | Keterangan |
|---|---|
| **Category** | Kategori produk |
| **Product** | Master barang (harga beli/jual, satuan, pajak, aktif) |
| **Barcode** | 1 produk → banyak barcode |
| **StockMovement** | **Ledger stok** — `qtyOnHand = SUM(qty)`; tipe: `SALE` / `PURCHASE` / `ADJUSTMENT` / `RETURN` / `OPNAME` |
| **Sale** | Nota penjualan (subtotal, diskon, pajak, total, bayar, kembali, status) |
| **SaleItem** | Baris nota — nama & harga di-**snapshot** saat transaksi |
| **Payment** | Pembayaran (mendukung split: 1 nota → banyak pembayaran) |
| **User** | Pengguna + peran + `pinHash` |
| **Setting** | Konfigurasi key–value (info toko, printer) |

---

## Menjalankan & Build

```bash
npm install
npm run dev          # frontend di browser (data mock in-memory) — iterasi UI cepat
npm run tauri:dev    # aplikasi desktop sungguhan (SQLite persisten)
npm run tauri:build  # installer .msi / .exe (release)
```

| Script | Fungsi |
|---|---|
| `dev` | Vite dev server (browser, mock repo) |
| `build` | `tsc --noEmit` + `vite build` (cek tipe + bundle frontend) |
| `tauri:dev` | Jalankan app desktop (via helper MSVC) |
| `tauri:build` | Bangun installer (via helper MSVC) |

> **Prasyarat build desktop:** Rust `stable-msvc` + Visual Studio 2022 Build Tools (workload
> "Desktop development with C++") + WebView2 (bawaan Windows 11).
> **Selalu pakai `npm run tauri:dev` / `npm run tauri:build`** (bukan `tauri` langsung) agar
> `scripts/with-msvc.mjs` memilih toolset C++ yang lengkap secara otomatis.

---

## Menambah Fitur Baru

1. **Butuh data baru?** Tambahkan method di antarmuka `Repo` (`src/data/repo.ts`), lalu
   implementasikan di **`mock-repo.ts`** dan **`sqlite-repo.ts`**.
2. **Butuh kolom/tabel baru?** Buat migrasi `src-tauri/migrations/0002_xxx.sql` dan daftarkan di
   `src-tauri/src/lib.rs`.
3. **Logika perhitungan** → taruh di `domain/` sebagai fungsi murni (mudah diuji).
4. **Layar baru** → `src/features/<nama>/`, daftarkan rute di `src/main.tsx` (bungkus `<Protected>`
   bila perlu batasan peran).

---

## Roadmap

Fitur yang disiapkan untuk pengembangan berikutnya (belum ada di v1):

- **POS lanjutan**: tahan transaksi (hold), void, retur penjualan, diskon per-nota.
- **Manajemen pengguna** lewat halaman Pengaturan (tambah/ubah PIN & peran).
- **Ekspor laporan** CSV/PDF.
- **Multi-perangkat** dalam satu toko (berbagi data via jaringan lokal) & **sinkron cloud**.
- **Aplikasi tablet** Android/iPad native (Tauri 2 mendukung mobile).
