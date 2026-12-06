# Todo Plan Implementasi Quick Wins — POS Kasir

Gunakan checklist ini untuk mengeksekusi peningkatan **QW-1 s.d. QW-7** secara bertahap. Rujukan rancangan teknis lengkap ada di [quick-wins-design.md](./quick-wins-design.md).

---

## Batch 1 — Kasir, Riwayat & Laporan (Frontend + Domain, Tanpa Perubahan Rust/DB)

### QW-1: Diskon Nota (*Order Discount*) di Kasir POS
- [x] **Perbarui kontrak `HeldSale` di `src/data/repo.ts`**: tambahkan `orderDiscount?: number` pada `HoldSaleInput` dan `HeldSaleData`.
- [x] **Implementasi `orderDiscount` pada `holdSale`/`getHeldSale`**:
  - [x] `src/data/sqlite/sales.ts`
  - [x] `src/data/mock/sales.ts`
- [x] **UI & State Diskon Nota di `src/features/pos/KasirPage.tsx`**:
  - [x] Tambah state mode (`"amount" | "percent"`), input nilai, dan kalkulasi `orderDiscountRp` (di-cap maksimal `subtotal - lineDiscounts`).
  - [x] Teruskan `orderDiscountRp` ke `calcTotals(lines, orderDiscountRp)`.
  - [x] Tambah tombol/editor inline **"+ Diskon nota"** di ringkasan keranjang (`aside`).
  - [x] Teruskan `orderDiscount: orderDiscountRp` saat memanggil `repo.createSale(...)` dan `repo.holdSale(...)`.
  - [x] Pulihkan `orderDiscount` saat `resumeHeld(...)` dan reset ke `0` saat `clearCart()`.

### QW-4: Cetak Ulang Struk (*Reprint*) di Riwayat Transaksi
- [x] **Penanda salinan di `src/domain/receipt.ts`**:
  - [x] Tambah `isCopy?: boolean` pada `ReceiptData`.
  - [x] Tampilkan baris `*** SALINAN STRUK ***` pada `sectionLines` bila `isCopy === true`.
- [x] **Tombol Cetak Ulang di `src/features/riwayat/RiwayatPage.tsx` (`SaleDetailDialog`)**:
  - [x] Muat `store`, `printerConfig`, `receiptConfig`, dan `printPrefs`.
  - [x] Buat mapper `SaleDetail -> ReceiptData` dengan `isCopy: true`.
  - [x] Tambah tombol **"Cetak Ulang"** di footer mode `"view"` (kecuali `HELD`), tangani metode `thermal` / `system` / fallback pratinjau + tampilkan pesan status cetak.

### QW-5: Pintasan Keyboard POS Lengkap
- [x] **Perluas handler keyboard di `src/features/pos/KasirPage.tsx`**:
  - [x] `F1`: Fokus & select input cari/scan barcode.
  - [x] `F2`: Buka pembayaran (bila keranjang isi & shift memenuhi syarat).
  - [x] `F4`: Buka modal tahan transaksi (bila keranjang isi).
  - [x] `F6`: Buka daftar transaksi tertahan.
  - [x] `F8`: Buka modal pilih pelanggan.
  - [x] `F9`: Buka/fokus editor diskon nota.
  - [x] `Esc`: Tutup editor diskon inline atau bersihkan input cari saat tidak ada modal terbuka.
- [x] **Indikator UI**:
  - [x] Tambahkan badge `<kbd>` pada tombol-tombol aksi terkait.
  - [x] Tambahkan tombol/popover **`? Pintasan`** di header `KasirPage.tsx`.

### QW-6: Filter Tanggal Kustom & Ekspor CSV Laporan
- [x] **Filter tanggal kustom di `src/features/laporan/LaporanPage.tsx`**:
  - [x] Tambah opsi `"Kustom"` pada pilihan rentang + dua input `<input type="date">` (`fromDate`, `toDate`) dengan validasi `fromDate <= toDate`.
- [x] **Ekspor CSV di `src/features/laporan/LaporanPage.tsx`**:
  - [x] Tambah tombol **"Ekspor CSV"** di toolbar laporan.
  - [x] Format ringkasan periode, metode pembayaran, penjualan harian, dan penjualan per produk memakai `toCSV()` lalu simpan dengan `downloadText()` dari `src/domain/csv.ts`.

### Verifikasi Batch 1
- [x] Tambah/perbarui unit test `src/domain/receipt.test.ts` (atau file test domain terkait) untuk `isCopy`.
- [x] Tambah test `holdSale`/`getHeldSale` dengan `orderDiscount` di `src/data/mock-repo.contract.test.ts`.
- [x] Jalankan `npm run build` (`tsc --noEmit && vite build`) — lulus tanpa error.
- [x] Jalankan test suite Vitest — semua lulus.

---

## Batch 2 — Pengaturan Pajak, Wajib Shift Kas & Cetak Laporan Z

### QW-2: Pengaturan Pajak / PPN & Input `taxRate` Produk/Varian
- [x] **Tipe & helper di `src/domain/types.ts`**:
  - [x] Tambah `TaxPrefs`, `DEFAULT_TAX_PREFS`, dan `mergeTaxPrefs()`.
- [x] **Kontrak & implementasi `Repo`**:
  - [x] Tambah `getTaxPrefs()`, `setTaxPrefs()`, serta `taxRate?: number` pada `NewVariantSpec`, `NewVariantInput`, dan `UpdateVariantInput` di `src/data/repo.ts`.
  - [x] Implementasi `getTaxPrefs`/`setTaxPrefs` di `src/data/sqlite/settings.ts` & `src/data/mock/settings.ts`.
  - [x] Teruskan `taxRate` saat buat/ubah produk & varian di `src/data/sqlite/catalog.ts` & `src/data/mock/catalog.ts` (serta `sqlite-repo.ts`/`mock-repo.ts` bila masih ada method terkait).
- [x] **UI Pengaturan & Produk**:
  - [x] Tambah bagian **Pajak / PPN** di `src/features/pengaturan/PengaturanPage.tsx`.
  - [x] Tambah input **Pajak (%)** di `src/features/produk/ProductForm.tsx` (prefill dari `taxPrefs`) dan form edit/tambah varian di `src/features/produk/ProdukPage.tsx`.

### QW-3: Wajib Shift Kas & Cetak Laporan Z
- [x] **Tipe & Settings `ShiftPrefs`**:
  - [x] Tambah `ShiftPrefs`, `DEFAULT_SHIFT_PREFS`, dan `mergeShiftPrefs()` di `src/domain/types.ts`.
  - [x] Tambah `getShiftPrefs()` & `setShiftPrefs()` di `src/data/repo.ts`, `src/data/sqlite/settings.ts`, dan `src/data/mock/settings.ts`.
- [x] **Formatter & Printer Laporan Z**:
  - [x] Tambah `ZReportData`, `formatZReportRows()`, dan `formatZReportText()` di `src/domain/receipt.ts`.
  - [x] Tambah `printPlainLines()` di `src/services/printing.ts` untuk cetak ESC/POS baris teks Laporan Z.
- [x] **UI Pengaturan, Kasir & Shift**:
  - [x] Tambah toggle **"Wajib buka shift sebelum transaksi"** di `src/features/pengaturan/PengaturanPage.tsx`.
  - [x] Di `src/features/pos/KasirPage.tsx`: muat `getActiveCashSession()` + `getShiftPrefs()`; tampilkan banner + tombol **"Buka Shift"** dan blokir bayar (`F2`) bila wajib shift aktif dan belum ada shift `OPEN`.
  - [x] Di `src/features/shift/ShiftPage.tsx`: tambah tombol **"Cetak Laporan Z"** pada modal detail shift (`CLOSED`) dan dialog konfirmasi setelah tutup shift.

### Verifikasi Batch 2
- [x] Tambah unit test `formatZReportRows` / `formatZReportText` dan `mergeTaxPrefs` / `mergeShiftPrefs`.
- [x] Tambah contract test `getTaxPrefs`/`setTaxPrefs`, `getShiftPrefs`/`setShiftPrefs`, serta `taxRate` varian di `src/data/mock-repo.contract.test.ts`.
- [x] Jalankan `npm run build` dan Vitest — semua lulus.

---

## Batch 3 — Multi-Gudang di POS/Pembelian & Input Batch saat Penerimaan

### QW-7: Pemilihan Gudang Aktif & Input Batch Kedaluwarsa
- [x] **Perbarui kontrak `src/data/repo.ts`**:
  - [x] Tambah `warehouseId?: string` pada `listCatalog(warehouseId?)`, `findVariantByCode(code, warehouseId?)`, `CreateSaleInput`, dan `CreatePurchaseInput`.
  - [x] Tambah `batchNo?: string | null` dan `expiryDate?: string | null` pada `PurchaseLineInput`.
- [x] **Implementasi Multi-Gudang di Data Layer**:
  - [x] `src/data/sqlite/catalog.ts` & `src/data/mock/catalog.ts`: filter stok per `warehouseId` bila parameter diisi.
  - [x] `src/data/sqlite/sales.ts` & `src/data/mock/sales.ts`: validasi stok & catat `StockMovement` memakai `input.warehouseId ?? DEFAULT_WAREHOUSE_ID`.
  - [x] `src/data/sqlite/purchasing.ts` & `src/data/mock/purchasing.ts`: catat `Purchase` & `StockMovement` memakai `input.warehouseId ?? DEFAULT_WAREHOUSE_ID`.
- [x] **Update Command Rust Atomik (`src-tauri/src/purchase.rs`)**:
  - [x] Tambah struct `StockBatchIn` dan `#[serde(default)] batches: Vec<StockBatchIn>` pada `CreatePurchasePayload`.
  - [x] Sisipkan baris ke tabel `StockBatch` di dalam transaksi `create_purchase_tx`.
  - [x] Siapkan payload `batches` di `src/data/sqlite/purchasing.ts` (dan simpan ke store mock di `src/data/mock/purchasing.ts`) untuk baris yang mengisi `batchNo` atau `expiryDate`.
- [x] **UI POS & Pembelian**:
  - [x] `src/features/pos/KasirPage.tsx`: tampilkan pemilih gudang aktif (bila `warehouses.length > 1`, simpan pilihan per perangkat di `localStorage` key `pos.warehouseId`), muat ulang katalog & kirim `warehouseId` ke `createSale`.
  - [x] `src/features/pembelian/PembelianPage.tsx`: tampilkan pemilih **"Masuk ke Gudang"** (bila `warehouses.length > 1`) serta input opsional **No. Batch** dan **Tgl Kedaluwarsa** pada baris form Penerimaan Barang.

### Verifikasi Batch 3 & Final
- [x] Tambah contract test di `src/data/mock-repo.contract.test.ts` untuk penjualan/pembelian pada gudang non-default + pembuatan `StockBatch` otomatis saat penerimaan pembelian.
- [x] Jalankan `npm run build` (`tsc --noEmit && vite build`) — lulus tanpa error.
- [x] Jalankan Vitest — semua lulus (64 test).
- [x] Jalankan `cargo check` di `src-tauri/` — kompilasi Rust bersih tanpa error.
- [ ] Uji manual di `npm run tauri:dev`:
  - [ ] Transaksi POS dengan diskon nota + pajak + wajib shift + shortcut keyboard.
  - [ ] Cetak ulang struk di Riwayat & cetak Laporan Z di Shift.
  - [ ] Ekspor CSV di Laporan melalui dialog simpan Tauri (`write_text_file`).
  - [ ] Penerimaan barang ke gudang tertentu dengan nomor batch & kedaluwarsa, lalu cek di halaman Stok, Transfer, dan Kedaluwarsa.
