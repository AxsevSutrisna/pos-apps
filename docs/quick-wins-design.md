# Dokumentasi Rancangan: Update & Modul Tambahan Quick Wins (POS Kasir)

Dokumen ini merangkum rancangan teknis **7 peningkatan Quick Wins (QW-1 s.d. QW-7)** untuk **POS Kasir** (`Tauri 2 + React 18 + TypeScript + SQLite`). Seluruh rancangan memaksimalkan fondasi arsitektur yang sudah ada (`domain/`, `data/repo.ts`, `data/sqlite/`, `data/mock/`, `services/`, `features/`, dan `src-tauri/`) dengan perubahan seminimal mungkin pada skema database maupun Rust.

> **Catatan skema:** **QW-1 s.d. QW-6 tidak memerlukan migrasi SQLite baru** karena kolom/tabel (`Sale.discount`, `ProductVariant.taxRate`, `CashSession`, `Setting`, `StockMovement.warehouseId`) dan fungsi murni inti (`calcTotals`, `toCSV`, `downloadText`, `printReceipt`) sudah tersedia. **QW-7** juga dapat berjalan tanpa migrasi tambahan karena kolom `warehouseId` di `Purchase`/`StockMovement` dan tabel `StockBatch` (migrasi `0019_stock_batch.sql`) sudah ada.

---

## 1. Ringkasan Paket Quick Wins

| Kode | Fitur / Modul | Lapisan Terdampak | Migrasi DB | Prioritas |
|---|---|---|---|---|
| **QW-1** | Diskon Nota (*Order Discount*) di Kasir POS | `features/pos`, `data/repo.ts`, `data/*/sales.ts` | Tidak ada | Tinggi |
| **QW-2** | Pengaturan Pajak / PPN & Input `taxRate` Varian | `domain/types.ts`, `data/*/settings.ts`, `data/*/catalog.ts`, `features/produk`, `features/pengaturan` | Tidak ada | Tinggi |
| **QW-3** | Wajib Shift Kas & Cetak Laporan Z (Thermal/Sistem) | `domain/receipt.ts`, `domain/types.ts`, `services/printing.ts`, `data/*/settings.ts`, `features/pos`, `features/shift`, `features/pengaturan` | Tidak ada | Tinggi |
| **QW-4** | Cetak Ulang Struk (*Reprint*) di Riwayat Transaksi | `domain/receipt.ts`, `features/riwayat` | Tidak ada | Tinggi |
| **QW-5** | Pintasan Keyboard POS Lengkap + Bantuan Shortcut | `features/pos` | Tidak ada | Tinggi |
| **QW-6** | Filter Tanggal Kustom & Ekspor CSV Laporan | `features/laporan`, `domain/csv.ts` | Tidak ada | Sedang |
| **QW-7** | Gudang Aktif di POS/Pembelian & Input Batch saat Terima Barang | `data/repo.ts`, `data/sqlite/*`, `data/mock/*`, `src-tauri/src/purchase.rs`, `features/pos`, `features/pembelian` | Tidak ada | Sedang |

---

## 2. Prinsip & Batasan Desain

1. **Dual-Runtime Parity (`SqliteRepo` & `MockRepo`)**
   Setiap penambahan atau perubahan method pada antarmuka `Repo` (`src/data/repo.ts`) wajib diimplementasikan secara konsisten di `src/data/sqlite/*` dan `src/data/mock/*`, serta diverifikasi oleh `src/data/mock-repo.contract.test.ts`.
2. **Satu Sumber Kebenaran di `src/domain/`**
   Perhitungan total (`calcTotals`), format teks struk & Laporan Z (`receipt.ts`), dan serialisasi CSV (`csv.ts`) tetap berupa fungsi murni bebas DOM/DB.
3. **Konsistensi Uang & Waktu**
   Nilai uang tetap memakai **Integer Rupiah** dan timestamp memakai string **ISO 8601**. Diskon persen dikonversi ke Rupiah saat kalkulasi di TypeScript.
4. **Pengaturan Aditif di Tabel `Setting`**
   Konfigurasi baru (`taxPrefs`, `shiftPrefs`) disimpan sebagai JSON di tabel `Setting` dengan helper `merge*` (mengikuti pola `mergePrintPrefs` dan `mergeReceiptConfig` di `src/domain/types.ts`) agar database lama tetap kompatibel tanpa migrasi.

---

## 3. Rancangan Detail Per Item

### QW-1: Diskon Nota (*Order Discount*) di Kasir POS

**Kondisi saat ini:**
- `calcTotals(lines, orderDiscount)` di `src/domain/cart.ts` dan `CreateSaleInput.orderDiscount` di `src/data/repo.ts` (sudah diproses di `src/data/sqlite/sales.ts` & `src/data/mock/sales.ts`) telah mendukung diskon tingkat nota.
- Namun `src/features/pos/KasirPage.tsx` baru memanggil `calcTotals(lines)` dan hanya menyediakan `LineDiscountEditor` per baris.

**Perubahan yang dirancang:**
1. **`src/features/pos/KasirPage.tsx`**:
   - Tambah state:
     - `orderDiscountOpen: boolean`
     - `orderDiscountMode: "amount" | "percent"`
     - `orderDiscountInput: string`
   - Hitung `orderDiscountRp` (memoized):
     - Basis diskon nota = `netAfterLineDiscounts` (`subtotal - totalLineDiscounts`).
     - Mode `"amount"`: `Math.min(netAfterLineDiscounts, Math.max(0, Math.round(Number(orderDiscountInput) || 0)))`.
     - Mode `"percent"`: `Math.min(netAfterLineDiscounts, Math.round(netAfterLineDiscounts * Math.min(100, Math.max(0, Number(orderDiscountInput) || 0)) / 100))`.
   - Ubah pemanggilan menjadi `calcTotals(lines, orderDiscountRp)`.
   - Di panel ringkasan keranjang (`aside`), tambahkan baris/tombol **"+ Diskon nota"** dengan editor inline (`Rp` / `%` + tombol `Terapkan` / `Hapus`).
   - Kirim `orderDiscount: orderDiscountRp` ke `repo.createSale(...)` pada `handlePay`.
   - Reset `orderDiscountInput` dan tutup editor pada `clearCart()`.
2. **Transaksi Tertahan (`HoldSaleInput` & `HeldSaleData` di `src/data/repo.ts`, `sqlite/sales.ts`, `mock/sales.ts`)**:
   - Tambah field opsional `orderDiscount?: number` pada `HoldSaleInput` dan `HeldSaleData` agar saat transaksi yang punya diskon nota ditahan lalu dipanggil kembali, nominal diskon nota ikut pulih.
   - Disimpan di JSON `HeldSale` yang sudah ada (tanpa mengubah kolom SQLite).

---

### QW-2: Pengaturan Pajak / PPN & Input `taxRate` Varian

**Kondisi saat ini:**
- `ProductVariant.taxRate` sudah ada di `src/domain/types.ts` dan skema SQLite, serta `calcTotals()` sudah menghitung `tax` per baris (`Math.round(lineTotal(l) * (l.taxRate ?? 0))`).
- `ProductForm.tsx` dan `ProdukPage.tsx` belum mengekspos input `taxRate`, dan belum ada pengaturan pajak default toko.

**Perubahan yang dirancang:**
1. **`src/domain/types.ts`**:
   - Tambah interface & helper:
     ```ts
     export interface TaxPrefs {
       enabled: boolean;
       defaultRatePct: number; // mis. 11 untuk PPN 11%
       label: string;          // default "PPN"
     }
     ```
     disertai `DEFAULT_TAX_PREFS` dan `mergeTaxPrefs()`.
2. **`src/data/repo.ts`, `src/data/sqlite/settings.ts`, `src/data/mock/settings.ts`**:
   - Tambah `getTaxPrefs(): Promise<TaxPrefs>` dan `setTaxPrefs(prefs: TaxPrefs): Promise<void>` (key `'taxPrefs'` di `Setting`).
   - Tambah `taxRate?: number` pada `NewVariantSpec`, `NewVariantInput`, dan `UpdateVariantInput` di `src/data/repo.ts`.
   - Teruskan `taxRate` saat `createProduct`, `createProductWithVariants`, `createVariant`, dan `updateVariant` di `sqlite/catalog.ts` & `mock/catalog.ts`.
3. **`src/features/pengaturan/PengaturanPage.tsx`**:
   - Tambah seksi **"Pajak / PPN"** pada `SettingsForm`:
     - Checkbox aktifkan pajak default produk baru.
     - Input tarif default (`%`, mis. `11`) dan label pajak (mis. `"PPN"`).
4. **`src/features/produk/ProductForm.tsx` & `src/features/produk/ProdukPage.tsx`**:
   - Tambah field input **`Pajak (%)`** (konversi `pct / 100` ↔ `taxRate * 100`) pada form buat produk dan modal edit/tambah varian.
   - Saat membuat produk baru, prefill tarif dari `taxPrefs.enabled ? taxPrefs.defaultRatePct : 0`.

---

### QW-3: Wajib Shift Kas & Cetak Laporan Z (Rekap Shift)

**Kondisi saat ini:**
- `ShiftPage.tsx` mengelola buka/tutup `CashSession` dan kas masuk/keluar, tetapi `KasirPage.tsx` belum mengecek apakah ada shift aktif (`getActiveCashSession()`).
- `ShiftPage.tsx` belum memiliki fitur cetak rekap shift (**Laporan Z**).

**Perubahan yang dirancang:**
1. **`src/domain/types.ts`, `src/data/repo.ts`, `sqlite/settings.ts`, `mock/settings.ts`**:
   - Tambah interface:
     ```ts
     export interface ShiftPrefs {
       requireOpenShift: boolean; // jika true, Kasir wajib punya shift OPEN sebelum bayar
     }
     ```
     dengan `DEFAULT_SHIFT_PREFS` (`{ requireOpenShift: false }`) dan `mergeShiftPrefs()`.
   - Tambah `getShiftPrefs()` & `setShiftPrefs()` (key `'shiftPrefs'` di `Setting`).
2. **`src/domain/receipt.ts` & `src/services/printing.ts`**:
   - Tambah `ZReportData` (`store`, `session`, `summary`) dan fungsi murni `formatZReportRows(data: ZReportData, paperWidth: 32 | 48): string[]` serta `formatZReportText(...)`:
     - Header toko & judul `LAPORAN Z / REKAP SHIFT`
     - Info shift (waktu buka, petugas buka, waktu tutup, petugas tutup, status)
     - Ringkasan transaksi (`salesCount`, breakdown per `PayMethod`)
     - Rekonsiliasi laci (`openingFloat`, `cashSales`, `cashIn`, `cashOut`, `expectedCash`, `countedCash`, `variance`)
     - Catatan shift (bila ada)
   - Tambah fungsi `printPlainLines(lines: string[], printer: PrinterConfig, copies?: number): Promise<void>` di `src/services/printing.ts` untuk mencetak baris teks ESC/POS (+ opsional buka laci) tanpa memerlukan objek `ReceiptConfig` transaksi.
3. **`src/features/pengaturan/PengaturanPage.tsx`**:
   - Tambah toggle **"Wajib buka shift sebelum transaksi di Kasir"**.
4. **`src/features/pos/KasirPage.tsx`**:
   - Muat `getActiveCashSession()` dan `getShiftPrefs()`.
   - Jika `shiftPrefs.requireOpenShift && !activeSession`:
     - Tampilkan banner peringatan di atas keranjang beserta tombol **"Buka Shift"** (mengarah ke `/shift` atau modal buka shift cepat).
     - Nonaktifkan tombol **Bayar (`F2`)** sampai shift aktif tersedia.
5. **`src/features/shift/ShiftPage.tsx`**:
   - Tambah tombol **"Cetak Laporan Z"** pada modal detail riwayat shift (`CLOSED`) dan pada konfirmasi setelah tutup shift berhasil (mendukung metode `thermal` dan fallback dialog sistem `printReceiptSystem`).

---

### QW-4: Cetak Ulang Struk (*Reprint*) di Riwayat Transaksi

**Kondisi saat ini:**
- `SaleDetailDialog` di `src/features/riwayat/RiwayatPage.tsx` menampilkan detail nota lengkap, namun belum bisa mencetak ulang struk.

**Perubahan yang dirancang:**
1. **`src/domain/receipt.ts`**:
   - Tambah properti opsional `isCopy?: boolean` pada `ReceiptData`.
   - Pada `sectionLines("info", ...)`, bila `d.isCopy` bernilai `true`, sisipkan baris penanda terpusat/rata kiri `*** SALINAN STRUK ***`.
2. **`src/features/riwayat/RiwayatPage.tsx`**:
   - Di dalam `SaleDetailDialog`, muat `store`, `printer`, `receiptCfg`, dan `printPrefs`.
   - Konversi `SaleDetail` → `ReceiptData` (dengan `isCopy: true`).
   - Tambahkan tombol **"Cetak Ulang"** pada mode `"view"` (terlihat selama `detail.status !== "HELD"`).
   - Hormati `printPrefs.method` (jika `"none"`, sediakan opsi cetak via dialog sistem atau pratinjau teks struk), dan tampilkan umpan balik hasil cetak di dalam modal.

---

### QW-5: Pintasan Keyboard POS Lengkap

**Kondisi saat ini:**
- `KasirPage.tsx` hanya menangani `F2` untuk membuka modal bayar.

**Perubahan yang dirancang (`src/features/pos/KasirPage.tsx`):**
- Perluas handler `keydown` pada `window` (nonaktif saat modal lain seperti `payOpen`, `holdOpen`, `heldListOpen`, `customerPickOpen` terbuka — kecuali `Esc`):
  - `F1`: Fokus ke input pencarian/scan barcode dan pilih seluruh teks (`searchRef.current?.focus(); searchRef.current?.select()`).
  - `F2`: Buka modal pembayaran (jika keranjang tidak kosong dan tidak terblokir wajib shift).
  - `F4`: Buka modal **Tahan Transaksi** (jika keranjang tidak kosong).
  - `F6`: Buka daftar **Transaksi Tertahan**.
  - `F8`: Buka modal pilih **Pelanggan**.
  - `F9`: Buka/fokus editor **Diskon Nota**.
  - `Esc`: Tutup editor diskon baris/nota yang terbuka, atau bersihkan kotak pencarian jika tidak ada modal aktif.
- Tambahkan badge label `<kbd>` ringkas pada tombol aksi (`F1`, `F2`, `F4`, `F6`, `F8`, `F9`) serta popover/modal bantuan **`? Pintasan`** di header kasir.

---

### QW-6: Filter Tanggal Kustom & Ekspor CSV Laporan

**Kondisi saat ini:**
- `src/features/laporan/LaporanPage.tsx` hanya punya preset `1 / 7 / 30 hari` dan belum memiliki tombol ekspor, meskipun `toCSV()` dan `downloadText()` di `src/domain/csv.ts` (yang memakai `write_text_file` di Rust untuk Tauri) sudah siap pakai.

**Perubahan yang dirancang (`src/features/laporan/LaporanPage.tsx`):**
1. **Filter Rentang Tanggal Kustom**:
   - Ubah kontrol rentang menjadi `Hari ini | 7 hari | 30 hari | Kustom`.
   - Saat `"Kustom"` dipilih, tampilkan dua input `type="date"` (`fromDate`, `toDate`) dengan default 7 hari terakhir dan validasi `fromDate <= toDate`.
2. **Ekspor CSV**:
   - Tambah tombol **"Ekspor CSV"** di toolbar `LaporanPage.tsx`.
   - Susun baris CSV melalui `toCSV()` mencakup:
     - Ringkasan periode (`Periode`, `Jumlah Transaksi`, `Omzet`, `Item Terjual`, `Estimasi Laba Kotor`, `Pengeluaran`, `Estimasi Laba Bersih`).
     - Rincian Metode Pembayaran (`Metode`, `Jumlah Transaksi`, `Nominal`).
     - Penjualan Harian (`Tanggal`, `Transaksi`, `Omzet`).
     - Penjualan per Produk (`Produk`, `Qty Terjual (Dasar)`, `Omzet`).
   - Ekspor memakai `downloadText(\`laporan-${fromStr}_${toStr}.csv\`, toCSV(rows))`.

---

### QW-7: Pemilihan Gudang Aktif (POS & Pembelian) + Input Batch saat Penerimaan

**Kondisi saat ini:**
- `Warehouse` dan `TransferPage.tsx` sudah ada, namun `sqlite/sales.ts` (`createSale`), `sqlite/catalog.ts` (`listCatalog`, `findVariantByCode`), dan `sqlite/purchasing.ts` (`createPurchase`) masih memakai `DEFAULT_WAREHOUSE_ID` atau menjumlahkan stok global lintas gudang.
- `src-tauri/src/purchase.rs` sudah menerima `warehouseId` di `PurchaseIn` dan `MovementIn`, tetapi belum menulis ke `StockBatch` (migrasi `0019_stock_batch.sql`).

**Perubahan yang dirancang:**
1. **Multi-Gudang di POS & Pembelian**:
   - **`src/data/repo.ts`**:
     - Tambah `warehouseId?: string` pada `listCatalog(warehouseId?: string)`, `findVariantByCode(code: string, warehouseId?: string)`, `CreateSaleInput`, dan `CreatePurchaseInput`.
   - **`src/data/sqlite/catalog.ts` & `src/data/mock/catalog.ts`**:
     - Bila `warehouseId` diberikan, hitung `stock = SUM(qty)` hanya untuk `m.warehouseId = $warehouseId` (fallback tetap seluruh gudang bila tidak dispesifikkan agar halaman katalog/laporan nilai stok global tidak berubah).
   - **`src/data/sqlite/sales.ts` & `src/data/mock/sales.ts`**:
     - Gunakan `const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;` pada query cek stok anti-oversell maupun saat menyusun `movementRows`.
   - **`src/data/sqlite/purchasing.ts` & `src/data/mock/purchasing.ts`**:
     - Gunakan `const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;` pada `purchase` dan `movementRows`.
   - **UI (`KasirPage.tsx` & `PembelianPage.tsx`)**:
     - Muat `listWarehouses()`. Bila `warehouses.length > 1`, tampilkan dropdown pemilih gudang aktif di header `KasirPage.tsx` (disimpan per perangkat di `localStorage` key `pos.warehouseId`) dan dropdown **"Masuk ke Gudang"** di form penerimaan `PembelianPage.tsx`.
2. **Input Batch & Kedaluwarsa saat Penerimaan Barang**:
   - **`src/data/repo.ts`**:
     - Tambah field opsional `batchNo?: string | null` dan `expiryDate?: string | null` pada `PurchaseLineInput`.
   - **`src-tauri/src/purchase.rs`**:
     - Tambah struct `StockBatchIn { id, variant_id, batch_no, expiry_date, qty, note, created_at }` dan field `#[serde(default)] batches: Vec<StockBatchIn>` pada `CreatePurchasePayload` (memakai `#[serde(default)]` agar tetap kompatibel).
     - Di dalam transaksi `create_purchase_tx`, sisipkan setiap baris ke tabel `StockBatch`.
   - **`src/data/sqlite/purchasing.ts` & `src/data/mock/purchasing.ts`**:
     - Untuk setiap item penerimaan yang memiliki `batchNo` atau `expiryDate` terisi, siapkan entri `StockBatch` dengan `qty = l.qty * factor` dan `note = "Penerimaan " + number`.
   - **`src/features/pembelian/PembelianPage.tsx`**:
     - Tambahkan input opsional **No. Batch** dan **Tgl Kedaluwarsa** pada setiap baris form Penerimaan Barang.

---

## 4. Rencana Verifikasi

Setiap batch perubahan harus lolos pengecekan berikut:
1. **Type-check & Bundle Frontend**: `npm run build` (`tsc --noEmit && vite build`).
2. **Unit & Contract Tests**:
   - Tambah unit test untuk fungsi murni baru di `domain/` (`receipt.ts` `isCopy` & `formatZReportRows`, kalkulasi diskon nota).
   - Perbarui `src/data/mock-repo.contract.test.ts` untuk menguji `TaxPrefs`, `ShiftPrefs`, `orderDiscount`, `warehouseId` di `createSale`/`createPurchase`, dan `batches` di `createPurchase`.
   - Jalankan Vitest.
3. **Build & Uji Desktop (khusus Batch 3 / final)**:
   - `cargo check` di `src-tauri/`.
   - `npm run tauri:dev` untuk verifikasi end-to-end SQLite, dialog simpan CSV (`write_text_file`), dan cetak struk/Laporan Z.
