# POS Kasir — Aplikasi Desktop Point of Sale

Aplikasi **kasir / Point of Sale (POS)** untuk satu toko: **offline, local-first, native Windows**.
Dibangun dengan **Tauri 2** (inti Rust + WebView) dengan frontend **React 18 + TypeScript + Vite +
Tailwind**, menyimpan data di **SQLite** lokal, dan mencetak ke **printer thermal ESC/POS**.

> **Status:** berjalan di Windows (satu PC), sudah berkembang dari POS dasar menjadi **mini-ERP toko**:
> multi-varian, satuan & konversi, harga grosir/tingkat harga, pembelian + PO + retur, opname, transfer
> gudang, shift kas, pelanggan & piutang, pengeluaran, batch kedaluwarsa, serta RBAC dinamis.
>
> **Login demo:** `superadmin`/`4321` · `owner`/`1234` · `admin`/`1111` · `kasir`/`0000`

---

## Daftar Isi
1. [Fitur](#fitur)
2. [Modul](#modul)
3. [Tech Stack](#tech-stack)
4. [Infrastruktur Proyek](#infrastruktur-proyek)
5. [Struktur Proyek](#struktur-proyek)
6. [Arsitektur & Prinsip](#arsitektur--prinsip)
7. [Model Data](#model-data)
8. [Migrasi Skema](#migrasi-skema)
9. [Hak Akses (RBAC)](#hak-akses-rbac)
10. [Command Rust](#command-rust)
11. [Menjalankan & Build](#menjalankan--build)
12. [Menambah Fitur Baru](#menambah-fitur-baru)
13. [Roadmap & Catatan Teknis](#roadmap--catatan-teknis)

---

## Fitur

### 🔐 Autentikasi & Hak Akses (RBAC)
- Login **username + PIN** (keypad angka, ramah layar sentuh).
- Peran bawaan: **Superadmin**, **Owner**, **Admin**, **Kasir** — plus peran **kustom**.
- **Permission granular** per modul (`<modul>.<aksi>`); **guard rute** otomatis (`<Protected>`).
- Superadmin **bypass** semua permission.
- **Sesi persisten** (tetap login setelah aplikasi dibuka ulang).
- PIN disimpan sebagai **hash PBKDF2-SHA256** (100k iterasi), bukan teks mentah.

### 🧾 Kasir / POS
- **Scan barcode** (scanner USB/HID) atau cari produk by nama/SKU/kode.
- Pilih **pelanggan** dan **tingkat harga** (Umum/Grosir/Reseller) — harga ikut menyesuaikan.
- **Keranjang**: tambah item, ubah qty (+/−), pilih **varian & satuan** (mis. pcs vs karton), diskon baris.
- Hitung **subtotal, diskon nota, pajak, total** real-time (uang = Integer Rupiah).
- **Pembayaran**: Tunai (kembalian, uang pas, denominasi cepat), QRIS, Kartu — mendukung **split payment**.
- **Penjualan kredit (kasbon)**: bila pembayaran < total dan pelanggan dipilih → sisa menjadi **piutang**.
- **Tahan transaksi (open bill)** dan panggil kembali nanti.
- Simpan → nomor nota harian `INV-YYYYMMDD-####`, **stok berkurang via ledger**, **HPP di-snapshot**.
- **Pratinjau struk** + **cetak thermal otomatis** (ESC/POS) atau dialog sistem + opsi buka laci kas.

### 🕘 Riwayat Transaksi
- Filter rentang waktu (Hari ini / 7 / 30 hari).
- Panel **detail nota** (item, pembayaran, pelanggan, status).
- **Void** transaksi COMPLETED (stok dikembalikan) dan **retur sebagian** (nota RETURNED bernilai negatif).

### 💵 Shift / Kas
- Buka sesi kas dengan **kas awal (opening float)**; hanya satu sesi OPEN pada satu waktu.
- **Kas masuk/keluar** di luar penjualan (setor, ambil, dsb).
- Tutup sesi: hitung **uang fisik**, bandingkan dengan **expected cash**, catat **selisih (variance)**.
- Riwayat sesi kas seperti laporan Z.

### 📦 Produk & Stok
- Katalog **produk → varian** (SKU, barcode ganda per varian, harga, pajak, min. stok, arsip).
- **Satuan & konversi** (satuan dasar + alternatif; stok selalu disimpan dalam satuan dasar).
- **Tingkat harga** (grup pelanggan) + override harga per (varian, grup, satuan) dan **harga grosir qty-break**.
- Pencarian & filter (kategori/status), badge stok (habis/menipis/aman), ringkasan nilai stok.
- **Tambah/ubah produk + varian**, kelola **kategori**, **impor CSV**, dan **cetak label barcode** (Code128).
- **Sesuaikan / opname stok** tercatat sebagai ledger dengan **alasan** (audit).

### 📊 Stok & Mutasi
- **Ledger stok real-time** — `stok = SUM(StockMovement.qty)` per (varian, gudang).
- Filter jenis mutasi: `SALE / PURCHASE / ADJUSTMENT / RETURN / OPNAME / TRANSFER`.
- Riwayat mutasi per produk + info gudang, referensi, dan pelaku.

### 🚨 Perlu Dipesan
- Daftar varian di bawah **min. stok**, dengan **saran qty pesan** dan estimasi biaya.

### 🧮 Stok Opname
- Sesi hitung fisik: stok sistem vs hasil hitung, selisih per baris.
- Posting menghasilkan mutasi `OPNAME` (stok jadi sesuai hitung) + arsip sesi untuk audit.

### 🔁 Transfer Gudang
- Pindahkan stok antar **gudang**; tiap baris menghasilkan dua mutasi `TRANSFER` (− asal, + tujuan).
- Tidak mengubah total stok global maupun HPP.

### 📉 Penyesuaian & Susut
- Laporan penyesuaian manual (rusak/hilang/kadaluarsa) dengan **alasan** dan **estimasi nilai susut**.

### ⏳ Kedaluwarsa
- Pencatatan **batch** (nomor batch + tanggal kedaluwarsa), filter **≤ 30 hari** / **sudah lewat**.

### 🚚 Pembelian
- **Supplier** + **penerimaan barang (goods receipt)**: stok masuk dan HPP diperbarui dengan
  **rata-rata bergerak (moving average)**.
- **Purchase Order (PO)**: pesan dulu, terima kemudian (PO OPEN → RECEIVED/CANCELLED).
- **Retur pembelian**: barang keluar ke supplier + koreksi HPP.
- Semua operasi tulis **atomik** (satu transaksi SQLite di Rust).

### 👥 Pelanggan & Piutang
- CRM pelanggan (nama, telepon, alamat, catatan) + ringkasan **piutang** & **total belanja**.
- **Kasbon**: daftar piutang OPEN/PAID, pembayaran cicilan (banyak pembayaran per piutang).

### 💳 Pengeluaran
- Biaya operasional (kategori, nominal, catatan) — terpisah dari mutasi laci kas; dipakai untuk laba bersih.

### 📈 Laporan & Dashboard
- **Dashboard**: pendapatan per hari, transaksi terbaru, stok perlu perhatian, barang tidak laku.
- **Laporan**: rentang Hari ini / 7 / 30 hari — penjualan, jumlah transaksi, item terjual, estimasi laba
  kotor, grafik harian, produk terlaris, rekap metode bayar, transaksi terbaru.

### ⚙️ Pengaturan & Desain Struk
- **Info toko** (nama, alamat, telepon) → tampil di struk.
- **Printer thermal**: host/IP, port (default 9100), tipe (EPSON/STAR), buka laci kas; tombol **uji cetak**.
- **Preferensi cetak**: thermal / dialog sistem / tanpa cetak, auto-print, jumlah salinan.
- **Desain struk**: lebar kertas (58/80mm), header/logo, urutan bagian, toggle field, label, layout item, footer.
- **Cadangan & pulihkan database** (desktop) via dialog berkas.
- **Pengguna**: tambah/ubah pengguna, reset PIN, atur peran, aktif/nonaktif.
- **Peran & Hak Akses**: buat peran kustom + atur matriks permission per modul.

---

## Modul

Setiap modul = satu folder di `src/features/`, memakai lapisan `domain`/`data`/`services` di bawahnya.

| Modul | Folder | Ringkas |
|---|---|---|
| Autentikasi | `features/auth` | Login username + PIN |
| Beranda / Dashboard | `features/home` | Ringkasan penjualan, stok, transaksi |
| Kasir / POS | `features/pos` | Transaksi, payment, grid produk, cetak struk |
| Riwayat Transaksi | `features/riwayat` | Detail nota, void, retur |
| Shift / Kas | `features/shift` | Buka/tutup sesi kas & rekonsiliasi laci |
| Produk & Stok | `features/produk` | Katalog, varian, impor, label, form produk |
| Stok & Mutasi | `features/stok` | Ledger stok |
| Perlu Dipesan | `features/reorder` | Reorder di bawah min. stok |
| Stok Opname | `features/opname` | Hitung fisik & posting selisih |
| Transfer Gudang | `features/transfer` | Pindah stok antar gudang |
| Penyesuaian & Susut | `features/susut` | Laporan penyesuaian manual |
| Kedaluwarsa | `features/kadaluwarsa` | Batch & tanggal kedaluwarsa |
| Pembelian | `features/pembelian` | Supplier, PO, penerimaan, retur |
| Pelanggan | `features/pelanggan` | CRM + piutang/kasbon |
| Pengeluaran | `features/pengeluaran` | Biaya operasional |
| Laporan | `features/laporan` | Agregasi penjualan |
| Pengaturan | `features/pengaturan` | Toko, printer, cadangan |
| Desain Struk | `features/struk` | Template & pratinjau struk |
| Pengguna | `features/pengguna` | Manajemen akun |
| Peran & Hak Akses | `features/peran` | Peran kustom & matriks permission |

---

## Tech Stack

| Lapisan | Teknologi | Catatan |
|---|---|---|
| **Shell desktop** | **Tauri 2** | Inti Rust + WebView2 (Windows); ukuran kecil, hemat RAM |
| **Bahasa** | **TypeScript** (frontend), **Rust** (core) | Rust seminimal mungkin (DB atomik, printer, backup) |
| **UI** | **React 18** + **Vite 6** + **Tailwind CSS 3** | SPA; `HashRouter` (aman di protokol Tauri) |
| **Routing** | **react-router-dom 6** | HashRouter + guard per permission |
| **Database** | **SQLite** via **`@tauri-apps/plugin-sql`** | File lokal `pos.db`, migrasi otomatis |
| **Tulis atomik** | **`sqlx`** (via plugin DB) | Command Rust menjalankan multi-tabel dalam satu transaksi |
| **Keamanan PIN** | **Web Crypto PBKDF2-SHA256** | Hash PIN (100k iterasi) |
| **Cetak struk** | **ESC/POS over TCP** | Encoder byte di TS → command Rust `print_receipt` |
| **Installer** | **Tauri bundler** | `.msi` (WiX) & `.exe` (NSIS) |
| **Build tool** | **tsc + Vite** (frontend), **Cargo** (Rust) | `tsc --noEmit` sebagai cek tipe |

**Dependensi utama** (lihat `package.json` & `src-tauri/Cargo.toml`):
`react`, `react-dom`, `react-router-dom`, `@fontsource-variable/inter`, `@tauri-apps/api`,
`@tauri-apps/plugin-sql`, `@tauri-apps/plugin-dialog`;
`tauri`, `tauri-plugin-sql` (fitur `sqlite`), `tauri-plugin-dialog`, `tauri-plugin-log`, `sqlx` (sqlite).

---

## Infrastruktur Proyek

Aplikasi berjalan **sepenuhnya di satu PC Windows**, tanpa server & tanpa internet.

```
┌──────────────── Aplikasi Tauri (.exe) ─────────────────────────┐
│  WebView2  →  React UI (TypeScript + Tailwind)                  │
│       │  invoke el('create_sale_tx', 'print_receipt', …) ↓      │
│  Inti Rust                                                      │
│   • SQLite (pos.db) via tauri-plugin-sql + 19 migrasi           │
│   • Transaksi atomik: sale, purchase, opname, transfer          │
│   • print_receipt → byte ESC/POS (TCP) · backup/restore DB      │
└─────────────────────────────────────────────────────────────────┘
        │ DB: %APPDATA%\com.poskasir.app\pos.db
        │ Printer thermal jaringan  ── TCP :9100 ──►
```

- **Database**: file `pos.db` di folder data aplikasi; **migrasi skema berjalan otomatis** oleh
  `tauri-plugin-sql` saat aplikasi start (didaftarkan di `src-tauri/src/lib.rs`).
- **Cetak**: frontend menyusun byte **ESC/POS** (`domain/receipt.ts` + `services/printing.ts`), lalu
  memanggil command Rust `print_receipt(host, port, data)` untuk membuka soket TCP ke printer + laci kas.
- **Dua mode runtime** (dipilih otomatis oleh `getRepo()`):
  - **Desktop (Tauri)** → `SqliteRepo` (data persisten).
  - **Browser (`npm run dev`)** → `MockRepo` in-memory (iterasi UI cepat).
- **Toolchain build (Windows)**: Rust `stable-msvc` + **Visual Studio 2022 Build Tools** (C++).
  Script `tauri:dev`/`tauri:build` memakai `scripts/with-msvc.mjs` untuk memilih toolset C++ otomatis.
- **Distribusi**: installer `.msi`/`.exe` dari `tauri build` (di `src-tauri/target/release/bundle/`).

---

## Struktur Proyek

Arsitektur **berlapis (clean architecture)**. Aturan ketergantungan: lapisan atas boleh mengimpor
lapisan di bawahnya, **tidak sebaliknya**.

```
pos-kasir/
├─ src/                         # Frontend (React + TypeScript)
│  ├─ domain/                   # ENTITAS & LOGIKA MURNI (tanpa IO/framework)
│  │  ├─ types.ts               #   tipe domain (Product, Variant, Sale, …)
│  │  ├─ cart.ts                #   hitung total keranjang
│  │  ├─ pricing.ts             #   resolve harga (grup + satuan + qty-break)
│  │  ├─ format.ts              #   format Rupiah & nomor nota
│  │  ├─ receipt.ts             #   susun teks struk + encoder ESC/POS
│  │  ├─ barcode128.ts          #   encoder Code128 (cetak label)
│  │  ├─ report.ts              #   agregasi laporan penjualan
│  │  ├─ rbac.ts                #   katalog permission + peran default
│  │  ├─ csv.ts                 #   util impor/ekspor CSV
│  │  └─ seed-data.ts           #   data demo (katalog, pengguna, toko)
│  ├─ data/                     # AKSES DATA
│  │  ├─ repo.ts                #   port `Repo` + getRepo() + input types
│  │  ├─ mock-repo.ts           #   composer in-memory (browser dev)
│  │  ├─ sqlite-repo.ts         #   composer SQLite (Tauri)
│  │  ├─ mock/                  #   slice per-domain mock (settings, …)
│  │  └─ sqlite/                #   slice per-domain SQLite (settings, …)
│  ├─ services/                 # LAYANAN LINTAS-FITUR (IO)
│  │  ├─ pin.ts                 #   hash/verifikasi PIN (PBKDF2)
│  │  ├─ printing.ts            #   byte ESC/POS + logo raster
│  │  └─ backup.ts              #   jembatan dialog cadangan/pulihkan DB
│  ├─ app/                      # KERANGKA APLIKASI
│  │  ├─ auth.tsx               #   AuthProvider + useAuth (sesi)
│  │  ├─ Protected.tsx          #   guard rute per permission
│  │  └─ AppLayout.tsx          #   sidebar + navigasi per peran
│  ├─ components/               # KOMPONEN UI BERSAMA
│  │  ├─ ErrorState, Field, Input, Modal, Pagination, StockBadge
│  │  └─ index.ts               #   barrel export
│  ├─ hooks/
│  │  ├─ useAsyncData.ts        #   hook pemuatan data async
│  │  └─ useClientPagination.ts #   paginasi sisi klien
│  ├─ features/                 # PRESENTASI PER FITUR (lihat tabel Modul)
│  ├─ index.css                 # Tailwind entry
│  └─ main.tsx                  # composition root (router + provider)
│
├─ src-tauri/                   # Shell desktop (Rust)
│  ├─ src/
│  │  ├─ lib.rs                 #   setup Tauri + plugin SQLite + 19 migrasi + handler
│  │  ├─ sale.rs                #   create_sale_tx, void_sale_tx (atomik)
│  │  ├─ purchase.rs            #   create_purchase_tx / _order_tx / _return_tx
│  │  ├─ opname.rs              #   post_opname_tx
│  │  ├─ transfer.rs            #   create_transfer_tx
│  │  ├─ printer.rs             #   print_receipt (TCP ESC/POS)
│  │  ├─ export.rs              #   write_text_file (ekspor)
│  │  └─ backup.rs              #   backup_database, restore_database
│  ├─ migrations/               #   0001…0019 (lihat Migrasi Skema)
│  ├─ capabilities/default.json #   izin (SQLite + dialog)
│  ├─ tauri.conf.json           #   konfigurasi app (identifier, window, bundle)
│  └─ Cargo.toml                #   dependensi Rust
│
├─ scripts/with-msvc.mjs        # pembungkus build: pilih toolset MSVC C++ yang benar
├─ index.html                   # entry Vite
├─ vite.config.ts · vitest.config.ts · tailwind.config.ts · tsconfig.json · postcss.config.mjs
└─ package.json
```

---

## Arsitektur & Prinsip

- **UI bergantung pada antarmuka `Repo`, bukan implementasinya.** `getRepo()` memilih SQLite (Tauri)
  atau mock (browser) — kode UI tak berubah. Cache berupa **promise** agar React StrictMode tidak
  menginisialisasi DB dua kali (SQLite single-writer).
- **Logika bisnis murni** (keranjang, harga, agregasi laporan, format, struk) hidup di `domain/` dan
  dipakai ulang semua implementasi repo → tidak ada duplikasi, mudah diuji.
- **Semua nilai uang = Integer Rupiah; tanggal = teks ISO** → konsisten antara mock & SQLite.
- **Tulis multi-tabel atomik di Rust.** Karena `tauri-plugin-sql` memakai connection pool, `BEGIN/COMMIT`
  terpisah dari TypeScript tidak aman. Command Rust mengambil pool plugin lalu menjalankan seluruh
  INSERT dalam satu `sqlx::Transaction`. **Perhitungan tetap di TypeScript** (satu sumber kebenaran);
  Rust hanya "penulis atomik" dari baris yang sudah disiapkan.
- **Stok berbasis ledger.** `stok = SUM(StockMovement.qty)` per (varian, gudang) — setiap perubahan punya
  jejak + alasan. Varian adalah unit yang benar-benar dijual & berstok (produk tanpa varian punya 1
  varian "Default").
- **HPP di-snapshot** ke `SaleItem.cost`/`PurchaseItem.avgCostAfter` agar laba historis tidak bergeser
  saat harga berubah; pembelian memakai **rata-rata bergerak**.
- **Migrasi aditif & bergaya backfill** — tiap perubahan skema menambah kolom/tabel (bukan menghapus),
  menjaga data lama tetap terbaca.

---

## Model Data

Disimpan di SQLite (lihat `src-tauri/migrations/`). Uang = `INTEGER` Rupiah, tanggal = teks ISO,
boolean = `INTEGER` (0/1). Total **~36 tabel**, dikelompokkan:

| Kelompok | Tabel | Keterangan |
|---|---|---|
| **Katalog** | `Category`, `Product`, `ProductVariant`, `ProductUnit`, `Barcode` | Produk → varian; satuan dasar + alternatif; barcode ganda per varian |
| **Harga** | `CustomerGroup`, `VariantPrice` | Tingkat harga & override per (varian, grup, satuan, minQty) |
| **Inventori** | `Warehouse`, `StockMovement`, `StockBatch` | Ledger stok per gudang; batch + kedaluwarsa |
| **Penjualan** | `Sale`, `SaleItem`, `Payment`, `HeldSale` | Nota (COMPLETED/HELD/VOID/RETURNED), snapshot harga & HPP, split payment, open bill |
| **Pembelian** | `Supplier`, `Purchase`, `PurchaseItem`, `PurchaseOrder`, `PurchaseOrderItem`, `PurchaseReturn`, `PurchaseReturnItem` | Goods receipt, PO, retur + moving average |
| **Opname & Transfer** | `StockOpname`, `StockOpnameItem`, `StockTransfer`, `StockTransferItem` | Hitung fisik & pindah gudang |
| **Kas & Keuangan** | `CashSession`, `CashMovement`, `Expense`, `Receivable`, `ReceivablePayment` | Shift, laci, pengeluaran, piutang |
| **CRM** | `Customer` | Pelanggan (beda dari `CustomerGroup`) |
| **RBAC** | `User`, `Role`, `Permission`, `RolePermission` | Pengguna + peran + permission |
| **Pengaturan** | `Setting` | key–value (toko, printer, struk, preferensi cetak) |

Status penting:
`SaleStatus` = `COMPLETED | HELD | VOID | RETURNED` ·
`StockMovementType` = `SALE | PURCHASE | ADJUSTMENT | RETURN | OPNAME | TRANSFER` ·
`PurchaseOrderStatus` = `OPEN | RECEIVED | CANCELLED` · `PayMethod` = `CASH | QRIS | CARD`.

---

## Migrasi Skema

Dijalankan otomatis oleh `tauri-plugin-sql` (terdaftar berurutan di `src-tauri/src/lib.rs`).

| Versi | File | Isi |
|---|---|---|
| 1 | `0001_init.sql` | Skema awal: Category, User, Product, Barcode, StockMovement, Sale, SaleItem, Payment, Setting |
| 2 | `0002_rbac.sql` | Role, Permission, RolePermission |
| 3 | `0003_saleitem_cost.sql` | Snapshot HPP per baris penjualan (`SaleItem.cost`) |
| 4 | `0004_variant_warehouse.sql` | ProductVariant, Warehouse + backfill varian default & kolom variant/warehouse |
| 5 | `0005_barcode_variant.sql` | Barcode milik varian (`Barcode.variantId`) |
| 6 | `0006_product_units.sql` | ProductUnit + snapshot satuan di SaleItem |
| 7 | `0007_purchasing.sql` | Supplier, Purchase, PurchaseItem (moving average) |
| 8 | `0008_price_lists.sql` | CustomerGroup, VariantPrice (daftar harga) |
| 9 | `0009_purchase_orders.sql` | PurchaseOrder, PurchaseOrderItem + tautan `Purchase.poId` |
| 10 | `0010_stock_opname.sql` | StockOpname, StockOpnameItem |
| 11 | `0011_purchase_returns.sql` | PurchaseReturn, PurchaseReturnItem |
| 12 | `0012_stock_transfer.sql` | StockTransfer, StockTransferItem |
| 13 | `0013_variant_minstock_archive.sql` | `minStock` + `isArchived` per varian |
| 14 | `0014_movement_reason.sql` | `StockMovement.reason` (alasan penyesuaian/susut) |
| 15 | `0015_sale_hold_return.sql` | HeldSale + `Sale.refSaleId` (retur) |
| 16 | `0016_cash_session.sql` | CashSession, CashMovement (shift kas) |
| 17 | `0017_customer_credit_expense.sql` | Customer, Receivable, ReceivablePayment, Expense, `Sale.customerId` |
| 18 | `0018_price_qtybreak.sql` | `VariantPrice.minQty` (harga grosir qty-break, tabel dibuat ulang) |
| 19 | `0019_stock_batch.sql` | StockBatch (batch + kedaluwarsa) |

---

## Hak Akses (RBAC)

Permission (`src/domain/rbac.ts`), penamaan `<modul>.<aksi>`:

| Key | Label |
|---|---|
| `pos.use` | Gunakan Kasir / POS |
| `produk.view` | Lihat Produk & Stok |
| `produk.manage` | Kelola produk & sesuaikan stok |
| `pembelian.manage` | Kelola pembelian / penerimaan barang |
| `laporan.view` | Lihat Laporan |
| `pengaturan.manage` | Kelola pengaturan toko & printer |
| `users.manage` | Kelola Pengguna |
| `roles.manage` | Kelola Peran & Hak Akses |

Matriks peran bawaan (Superadmin = bypass semua):

| Permission | Owner | Admin | Kasir |
|---|:-:|:-:|:-:|
| `pos.use` | ✅ | ✅ | ✅ |
| `produk.view` | ✅ | ✅ | — |
| `produk.manage` | ✅ | ✅ | — |
| `pembelian.manage` | ✅ | ✅ | — |
| `laporan.view` | ✅ | ✅ | — |
| `pengaturan.manage` | ✅ | — | — |
| `users.manage` | ✅ | — | — |
| `roles.manage` | — | — | — |

Peran **kustom** dapat dibuat di halaman **Peran & Hak Akses**; guard rute memakai
`<Protected permission="…">` (lihat `src/main.tsx`).

---

## Command Rust

Dipanggil frontend via `invoke` (lihat `src-tauri/src/lib.rs`).

| Command | Fungsi |
|---|---|
| `create_sale_tx` | Tulis Sale + SaleItem + StockMovement + Payment (+ piutang) atomik |
| `void_sale_tx` | Void penjualan + kembalikan stok atomik |
| `create_purchase_tx` | Penerimaan barang + stok + HPP moving average atomik |
| `create_purchase_order_tx` | Buat PO (tanpa efek stok) |
| `create_purchase_return_tx` | Retur pembelian + koreksi stok/HPP |
| `post_opname_tx` | Posting selisih hitung fisik |
| `create_transfer_tx` | Transfer stok antar gudang (dua mutasi per baris) |
| `print_receipt` | Kirim byte ESC/POS ke printer TCP (+ buka laci) |
| `write_text_file` | Tulis teks ke berkas (ekspor CSV/label) |
| `backup_database` | Salin `pos.db` ke path tujuan |
| `restore_database` | Ganti isi `pos.db` dari berkas cadangan |

---

## Menjalankan & Build

```bash
npm install
npm run dev          # frontend di browser (data mock in-memory) — iterasi UI cepat
npm test             # test domain + contract test MockRepo (Vitest)
npm run tauri:dev    # aplikasi desktop sungguhan (SQLite persisten)
npm run tauri:build  # installer .msi / .exe (release)
```

| Script | Fungsi |
|---|---|
| `dev` | Vite dev server (browser, mock repo) |
| `build` | `tsc --noEmit` + `vite build` (cek tipe + bundle frontend) |
| `test` / `test:watch` | Vitest: unit domain + contract test `Repo` (mock) |
| `tauri:dev` | Jalankan app desktop (via helper MSVC) |
| `tauri:build` | Bangun installer (via helper MSVC) |

> **Prasyarat build desktop:** Rust `stable-msvc` + Visual Studio 2022 Build Tools (workload
> "Desktop development with C++") + WebView2 (bawaan Windows 11).
> **Selalu pakai `npm run tauri:dev` / `npm run tauri:build`** (bukan `tauri` langsung) agar
> `scripts/with-msvc.mjs` memilih toolset C++ yang lengkap secara otomatis.

---

## Menambah Fitur Baru

1. **Butuh data baru?** Tambahkan method di antarmuka `Repo` (`src/data/repo.ts`), lalu implementasikan
   di **`mock-repo.ts`** dan **`sqlite-repo.ts`**.
2. **Butuh kolom/tabel baru?** Buat migrasi `src-tauri/migrations/00XX_xxx.sql` (aditif) dan daftarkan
   di `src-tauri/src/lib.rs`.
3. **Tulis multi-tabel?** Tambah command Rust atomik (pola `sale.rs`/`purchase.rs`), hitung di TS lalu
   kirim baris siap-tulis ke Rust.
4. **Logika perhitungan** → taruh di `domain/` sebagai fungsi murni (mudah diuji).
5. **Layar baru** → `src/features/<nama>/`, daftarkan rute di `src/main.tsx` (bungkus `<Protected
   permission="…">`), dan tambahkan entri navigasi di `src/app/AppLayout.tsx`.

---

## Roadmap & Catatan Teknis

**Roadmap (belum ada):**
- FEFO otomatis untuk stok per-batch (saat ini batch hanya informatif).
- Ekspor laporan CSV/PDF yang lengkap (saat ini via `write_text_file`).
- Multi-perangkat satu toko (berbagi data via jaringan lokal) & sinkron cloud.
- Aplikasi tablet Android/iPad native (Tauri 2 mendukung mobile).

**Catatan teknis (utang teknis):**
- Dulu `src/data/sqlite-repo.ts` (±2.900 baris) dan `src/data/mock-repo.ts` (±2.750 baris) adalah dua
  objek raksasa berisi 91 method. **Refactor bertahap sedang berjalan**: method dipecah ke slice
  per-domain di `src/data/sqlite/` & `src/data/mock/`, lalu dikomposisikan ulang di file induk.
  Dimulai dari `settings`, `catalog`, `units`, `inventory`, `sales`, `purchasing`, dan `cash`; slice
  berikutnya menyusul (crm, report, rbac, seed).
- **Jaring pengaman**: `npm test` menjalankan Vitest — unit test domain + *contract test* `Repo`
  terhadap MockRepo, agar perilaku tidak berubah saat file dipecah.
- README ini menggambarkan kondisi **terkini**; pertahankan saat menambah modul/migrasi.
