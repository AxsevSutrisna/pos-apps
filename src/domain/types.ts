// Tipe domain — cerminan skema database (lihat legacy/prisma/schema.prisma).
// Tanggal disimpan sebagai string ISO agar seragam antara mock & SQLite.

export interface Permission {
  key: string;
  label: string;
  module: string;
}

export interface Role {
  id: string;
  name: string;
  isSuperadmin: boolean;
  isSystem: boolean; // peran bawaan — tak boleh dihapus/ganti nama
}

/** Pengguna (data publik — tanpa PIN/hash), dengan peran & permission efektif. */
export interface User {
  id: string;
  name: string;
  username: string;
  isActive: boolean;
  roleId: string;
  roleName: string;
  isSuperadmin: boolean;
  permissions: string[]; // key permission efektif; kosong utk superadmin (bypass)
}

export interface Category {
  id: string;
  name: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  categoryId: string | null;
  unit: string;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: boolean;
}

/**
 * Varian/SKU — unit yang sebenarnya dijual & berstok. Setiap Product punya ≥1
 * varian; produk "tanpa varian" tetap memiliki satu varian default. SaleItem &
 * StockMovement mereferensi variantId (fondasi P1 inventory mini-ERP).
 */
export interface ProductVariant {
  id: string;
  productId: string;
  name: string; // mis. "Default", "Merah / L"
  sku: string | null;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: boolean;
  minStock: number; // ambang "stok menipis" (default 5)
  isArchived: boolean; // soft-delete: tersembunyi tapi riwayat tetap ada
}

/** Gudang/lokasi stok. Untuk sekarang 1 gudang default; movement mereferensi warehouseId. */
export interface Warehouse {
  id: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
}

/**
 * Satuan transaksi sebuah produk. `factor` = berapa satuan DASAR untuk 1 satuan
 * ini (satuan dasar punya factor 1 & isBase=true). Stok selalu disimpan dalam
 * satuan dasar; jual/beli boleh pakai satuan alternatif (mis. 1 karton = 24 pcs).
 */
export interface ProductUnit {
  id: string;
  name: string;
  factor: number; // satuan dasar per 1 satuan ini
  isBase: boolean;
}

/** Kelompok pelanggan = tingkat harga (mis. Umum/Eceran, Grosir, Reseller). */
export interface CustomerGroup {
  id: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
}

/** Override harga jual untuk kombinasi (varian, grup, satuan, min. qty). */
export interface VariantPriceOverride {
  groupId: string;
  unitName: string;
  minQty: number; // harga berlaku bila qty >= minQty (1 = harga dasar/eceran)
  price: number;
}

/** Baris batch stok dengan tanggal kedaluwarsa (laporan kedaluwarsa). */
export interface StockBatchRow {
  id: string;
  variantId: string;
  productName: string;
  variantName: string;
  batchNo: string | null;
  expiryDate: string | null; // YYYY-MM-DD
  qty: number; // qty diterima (catatan penerimaan)
  remaining: number; // sisa efektif hasil rekonsiliasi FEFO dengan stok terkini
  note: string | null;
  createdAt: string;
}

export interface Barcode {
  id: string;
  code: string;
  productId: string;
  variantId: string; // barcode milik varian (fondasi P1)
}

export type StockMovementType =
  | "SALE"
  | "PURCHASE"
  | "ADJUSTMENT"
  | "RETURN"
  | "OPNAME"
  | "TRANSFER";

export interface StockMovement {
  id: string;
  productId: string;
  variantId: string; // varian yang bergerak (fondasi P1)
  warehouseId: string; // gudang tempat pergerakan (fondasi P1)
  type: StockMovementType;
  qty: number; // + masuk, - keluar
  ref: string | null;
  reason?: string | null; // alasan penyesuaian (rusak/hilang/kadaluarsa/…)
  at: string; // ISO
  userId: string | null;
}

/** Satu baris penyesuaian stok manual (untuk laporan susut). */
export interface AdjustmentRow {
  id: string;
  at: string;
  productName: string;
  variantName: string;
  unit: string;
  reason: string | null;
  qty: number; // ± satuan dasar
  costPrice: number; // HPP terkini (untuk estimasi nilai)
}

/** Baris ringkas riwayat sesi stok opname. */
export interface StockOpnameRow {
  id: string;
  number: string;
  at: string;
  note: string | null;
  itemCount: number; // jumlah baris dihitung
  changed: number; // baris dengan selisih ≠ 0
  netDiff: number; // total selisih (satuan dasar, + lebih / - kurang)
}

/** Satu baris riwayat mutasi stok (untuk halaman Stok). qty dalam satuan dasar. */
export interface StockLedgerRow {
  id: string;
  at: string; // ISO
  productName: string;
  variantName: string;
  unitName: string; // satuan dasar produk
  warehouseName: string | null; // gudang tempat pergerakan
  type: StockMovementType;
  qty: number; // + masuk, - keluar (satuan dasar)
  ref: string | null;
  userName: string | null;
}

/** Baris ringkas riwayat transfer antar gudang. */
export interface StockTransferRow {
  id: string;
  number: string;
  at: string;
  fromName: string | null;
  toName: string | null;
  itemCount: number;
  note: string | null;
}

export type PayMethod = "CASH" | "QRIS" | "CARD";

export interface SaleItem {
  id: string;
  saleId: string;
  productId: string;
  variantId: string; // varian yang terjual (fondasi P1)
  name: string;
  qty: number; // jumlah dalam SATUAN TERJUAL
  price: number; // harga per satuan terjual (= harga dasar × unitFactor)
  cost: number; // HPP per satuan terjual (snapshot; = HPP dasar × unitFactor)
  unitName: string; // nama satuan terjual (mis. "pcs", "karton")
  unitFactor: number; // satuan dasar per 1 satuan terjual (snapshot)
  discount: number;
  lineTotal: number;
}

export interface Payment {
  id: string;
  saleId: string;
  method: PayMethod;
  amount: number;
  at: string;
}

export type SaleStatus = "COMPLETED" | "HELD" | "VOID" | "RETURNED";

export interface Sale {
  id: string;
  number: string;
  at: string;
  cashierId: string | null;
  status: SaleStatus;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  change: number;
  note: string | null;
}

/** Ringkasan satu keranjang yang ditahan (daftar "Transaksi Tertahan"). */
export interface HeldSaleRow {
  id: string;
  label: string | null;
  at: string;
  itemCount: number;
  total: number;
}

/** Baris ringkas untuk daftar Riwayat Transaksi. */
export interface SaleListRow {
  id: string;
  number: string;
  at: string;
  cashierName: string | null;
  status: SaleStatus;
  total: number;
  refSaleId: string | null;
}

/** Satu item dalam detail transaksi (dengan qty yang sudah diretur sebelumnya). */
export interface SaleDetailItem {
  id: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number; // satuan terjual (negatif pada nota retur)
  price: number;
  cost: number;
  unitName: string;
  unitFactor: number;
  discount: number;
  lineTotal: number;
  returnedQty: number; // sudah diretur sebelumnya (satuan terjual, ≥ 0)
}

/** Detail lengkap satu transaksi untuk panel Riwayat (+ void/retur). */
export interface SaleDetail {
  id: string;
  number: string;
  at: string;
  cashierId: string | null;
  cashierName: string | null;
  customerName: string | null;
  status: SaleStatus;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  change: number;
  note: string | null;
  refSaleId: string | null;
  refNumber: string | null; // nomor nota asal (untuk nota retur)
  items: SaleDetailItem[];
  payments: { method: PayMethod; amount: number }[];
}

// ---- Shift / sesi kas ----

export type CashSessionStatus = "OPEN" | "CLOSED";
export type CashMovementType = "CASH_IN" | "CASH_OUT";

export interface CashSession {
  id: string;
  openedAt: string;
  openedByName: string | null;
  openingFloat: number; // kas awal
  closedAt: string | null;
  closedByName: string | null;
  countedCash: number | null; // uang fisik saat tutup
  expectedCash: number | null; // perkiraan laci saat tutup (snapshot)
  status: CashSessionStatus;
  note: string | null;
}

export interface CashMovementRow {
  id: string;
  at: string;
  type: CashMovementType;
  amount: number;
  note: string | null;
  userName: string | null;
}

// ---- Pelanggan / CRM ----

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
}

/** Baris daftar pelanggan dengan ringkasan piutang & total belanja. */
export interface CustomerRow extends Customer {
  outstanding: number; // total piutang berjalan (status OPEN)
  totalSpent: number; // total belanja (penjualan COMPLETED + RETURNED)
}

// ---- Piutang (kasbon) ----

export type ReceivableStatus = "OPEN" | "PAID";

export interface ReceivableRow {
  id: string;
  customerId: string;
  customerName: string | null;
  saleId: string | null;
  saleNumber: string | null;
  amount: number;
  paidAmount: number;
  remaining: number;
  status: ReceivableStatus;
  createdAt: string;
  note: string | null;
}

export interface ReceivablePaymentRow {
  id: string;
  at: string;
  amount: number;
  method: PayMethod;
  userName: string | null;
  note: string | null;
}

// ---- Hutang supplier (accounts payable) ----

export type PayableStatus = "OPEN" | "PAID";

export interface PayableRow {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  purchaseId: string | null;
  purchaseNumber: string | null;
  amount: number;
  paidAmount: number;
  remaining: number;
  status: PayableStatus;
  dueDate: string | null;
  createdAt: string;
  note: string | null;
}

export interface PayablePaymentRow {
  id: string;
  at: string;
  amount: number;
  method: PayMethod;
  userName: string | null;
  note: string | null;
}

// ---- Konsinyasi / titip jual ----

export type ConsignmentStatus = "OPEN" | "SETTLED";

export interface ConsignmentRow {
  id: string;
  number: string;
  at: string;
  supplierName: string | null;
  status: ConsignmentStatus;
  itemCount: number;
  totalQty: number;
  estValue: number; // nilai titipan (qty × harga titip)
}

export interface ConsignmentItemRow {
  id: string;
  variantId: string;
  name: string;
  qty: number;
  unitPrice: number;
  qtyReturned: number;
  qtySold: number;
}

export interface ConsignmentDetail {
  id: string;
  number: string;
  at: string;
  supplierId: string | null;
  supplierName: string | null;
  status: ConsignmentStatus;
  note: string | null;
  items: ConsignmentItemRow[];
}

// ---- Jejak audit (audit log) ----

export interface AuditLogRow {
  id: string;
  at: string;
  userId: string | null;
  userName: string | null;
  action: string;
  detail: string | null;
  refType: string | null;
  refId: string | null;
  approvedBy: string | null;
}

// ---- Stok mati (slow-moving) ----

export interface DeadStockRow {
  variantId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  categoryName: string | null;
  unit: string;
  stock: number;
  costPrice: number;
  stockValue: number; // stok × HPP
  lastSoldAt: string | null; // null = belum pernah terjual
  daysSinceSold: number | null; // null = belum pernah terjual
}

// ---- Pengeluaran ----

export interface ExpenseRow {
  id: string;
  at: string;
  category: string | null;
  amount: number;
  note: string | null;
  userName: string | null;
}

/** Rekap satu sesi kas (dihitung langsung; expected live untuk sesi OPEN). */
export interface CashSessionSummary {
  session: CashSession;
  cashSales: number; // pembayaran tunai neto (retur tunai mengurangi)
  cashIn: number;
  cashOut: number;
  expectedCash: number; // openingFloat + cashSales + cashIn - cashOut
  variance: number | null; // countedCash - expectedCash (null bila belum tutup)
  salesCount: number; // transaksi COMPLETED dalam rentang sesi
  byMethod: { method: PayMethod; amount: number; count: number }[];
  movements: CashMovementRow[];
}

/** Satu varian siap-jual dengan stok terhitung (POS & daftar varian). */
export interface VariantRow {
  id: string; // variantId
  productId: string;
  productName: string;
  variantName: string; // "Default" atau mis. "Merah / L"
  sku: string | null;
  barcode: string | null;
  unit: string; // satuan dari produk induk
  categoryName: string | null;
  costPrice: number;
  sellPrice: number; // harga retail per satuan dasar (fallback)
  taxRate: number;
  isActive: boolean;
  minStock: number; // ambang "stok menipis"
  stock: number;
  prices: VariantPriceOverride[]; // override harga grosir/reseller (kosong di hasil scan)
}

/** Produk beserta daftar variannya (halaman Produk — tampilan ter-grup). */
export interface ProductWithVariants {
  id: string;
  name: string;
  categoryId: string | null; // untuk prefill form edit
  categoryName: string | null;
  unit: string; // nama satuan dasar
  isActive: boolean;
  variants: VariantRow[];
  units: ProductUnit[]; // satuan yang bisa dipakai (dasar + alternatif)
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  isActive: boolean;
}

/** Baris ringkas daftar pembelian (halaman Pembelian). */
export interface PurchaseRow {
  id: string;
  number: string;
  at: string; // ISO
  supplierName: string | null;
  total: number; // pengeluaran riil (Rupiah)
  itemCount: number; // jumlah baris
}

export type PurchaseOrderStatus = "OPEN" | "RECEIVED" | "CANCELLED";

/** Baris ringkas daftar pesanan pembelian (PO). */
export interface PurchaseOrderRow {
  id: string;
  number: string;
  at: string;
  supplierName: string | null;
  status: PurchaseOrderStatus;
  total: number; // estimasi (Rupiah)
  itemCount: number;
}

export interface PurchaseOrderItemRow {
  id: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitName: string;
  unitFactor: number;
  unitCost: number; // estimasi per satuan beli
  lineTotal: number;
}

/** PO lengkap dengan baris (untuk proses penerimaan). */
export interface PurchaseOrderDetail {
  id: string;
  number: string;
  at: string;
  supplierId: string | null;
  supplierName: string | null;
  status: PurchaseOrderStatus;
  note: string | null;
  total: number;
  items: PurchaseOrderItemRow[];
}

export interface StoreInfo {
  name: string;
  address?: string;
  phone?: string;
}

export interface PrinterConfig {
  host: string; // IP printer thermal, mis. "192.168.1.50"
  port: number; // default 9100
  type: "EPSON" | "STAR";
  openDrawer: boolean; // buka laci kas setelah cetak
}

/** Bagian struk yang bisa diurutkan ulang. */
export type ReceiptSectionKey = "logo" | "header" | "info" | "items" | "totals" | "footer";
export const RECEIPT_SECTION_ORDER: ReceiptSectionKey[] = [
  "logo",
  "header",
  "info",
  "items",
  "totals",
  "footer",
];

/** Template/desain struk yang dapat dikustomisasi (disimpan di Setting key 'receipt'). */
export interface ReceiptConfig {
  paperWidth: 32 | 48; // 58mm = 32 kolom, 80mm = 48 kolom
  headerAlign: "center" | "left";
  headerExtra: string; // baris tambahan header (multi-baris via "\n")
  showAddress: boolean; // tampilkan alamat toko
  showPhone: boolean; // tampilkan telepon toko
  showLogo: boolean; // tampilkan & cetak logo
  logoDataUrl: string | null; // gambar logo (data URL); dicetak sbg raster monokrom
  sectionOrder: ReceiptSectionKey[]; // urutan bagian struk
  show: {
    number: boolean;
    dateTime: boolean;
    cashier: boolean;
    itemDetail: boolean; // rincian "qty x harga" per item
    subtotal: boolean;
    discount: boolean; // hanya tampil bila nilai > 0
    tax: boolean; // hanya tampil bila nilai > 0
    payments: boolean;
    change: boolean;
  };
  labels: {
    number: string;
    dateTime: string;
    cashier: string;
    subtotal: string;
    discount: string;
    tax: string;
    total: string;
    change: string;
  };
  itemLayout: "two-line" | "one-line";
  footerText: string; // ucapan/catatan footer (multi-baris via "\n")
}

/** Default struk — mencerminkan format lama agar kompatibel. */
export const DEFAULT_RECEIPT_CONFIG: ReceiptConfig = {
  paperWidth: 32,
  headerAlign: "center",
  headerExtra: "",
  showAddress: true,
  showPhone: true,
  showLogo: false,
  logoDataUrl: null,
  sectionOrder: [...RECEIPT_SECTION_ORDER],
  show: {
    number: true,
    dateTime: true,
    cashier: true,
    itemDetail: true,
    subtotal: true,
    discount: true,
    tax: true,
    payments: true,
    change: true,
  },
  labels: {
    number: "No",
    dateTime: "Waktu",
    cashier: "Kasir",
    subtotal: "Subtotal",
    discount: "Diskon",
    tax: "Pajak",
    total: "TOTAL",
    change: "Kembali",
  },
  itemLayout: "two-line",
  footerText: "Terima kasih telah berbelanja",
};

/** Pastikan urutan bagian valid: semua kunci ada tepat sekali, buang yang asing. */
export function normalizeSectionOrder(
  order: ReceiptSectionKey[] | null | undefined,
): ReceiptSectionKey[] {
  const seen = new Set<ReceiptSectionKey>();
  const out: ReceiptSectionKey[] = [];
  for (const k of order ?? []) {
    if (RECEIPT_SECTION_ORDER.includes(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  for (const k of RECEIPT_SECTION_ORDER) if (!seen.has(k)) out.push(k);
  return out;
}

/** Metode pencetakan struk saat transaksi selesai. */
export type PrintMethod = "thermal" | "system" | "none";

/** Preferensi pencetakan (disimpan di Setting key 'printPrefs'). */
export interface PrintPrefs {
  method: PrintMethod; // thermal (ESC/POS), system (dialog OS), none (digital)
  autoPrint: boolean; // cetak otomatis setelah transaksi (vs tombol manual)
  copies: number; // jumlah salinan (thermal), 1..3
}

export const DEFAULT_PRINT_PREFS: PrintPrefs = {
  method: "thermal",
  autoPrint: true,
  copies: 1,
};

export function mergePrintPrefs(p: Partial<PrintPrefs> | null | undefined): PrintPrefs {
  const d = DEFAULT_PRINT_PREFS;
  if (!p) return d;
  const method: PrintMethod =
    p.method === "system" || p.method === "none" ? p.method : "thermal";
  return {
    method,
    autoPrint: p.autoPrint ?? d.autoPrint,
    copies: Math.min(3, Math.max(1, Math.round(p.copies ?? d.copies))),
  };
}

/** Preferensi pajak / PPN toko (disimpan di Setting key 'taxPrefs'). */
export interface TaxPrefs {
  enabled: boolean; // aktifkan pajak default saat membuat produk baru
  defaultRatePct: number; // persen, mis. 11 untuk PPN 11%
  label: string; // label tampilan pajak, mis. "PPN"
}

export const DEFAULT_TAX_PREFS: TaxPrefs = {
  enabled: false,
  defaultRatePct: 11,
  label: "PPN",
};

export function mergeTaxPrefs(p: Partial<TaxPrefs> | null | undefined): TaxPrefs {
  const d = DEFAULT_TAX_PREFS;
  if (!p) return d;
  const rawPct = Number(p.defaultRatePct);
  const defaultRatePct = Number.isFinite(rawPct)
    ? Math.min(100, Math.max(0, Math.round(rawPct * 100) / 100))
    : d.defaultRatePct;
  return {
    enabled: Boolean(p.enabled ?? d.enabled),
    defaultRatePct,
    label: (p.label ?? d.label).trim() || d.label,
  };
}

/** Preferensi operasional shift kasir (disimpan di Setting key 'shiftPrefs'). */
export interface ShiftPrefs {
  requireOpenShift: boolean; // bila true, Kasir wajib punya shift OPEN sebelum transaksi
}

export const DEFAULT_SHIFT_PREFS: ShiftPrefs = {
  requireOpenShift: false,
};

export function mergeShiftPrefs(p: Partial<ShiftPrefs> | null | undefined): ShiftPrefs {
  const d = DEFAULT_SHIFT_PREFS;
  if (!p) return d;
  return {
    requireOpenShift: Boolean(p.requireOpenShift ?? d.requireOpenShift),
  };
}

/** Gabungkan config tersimpan (mungkin parsial/lama) di atas default. */
export function mergeReceiptConfig(p: Partial<ReceiptConfig> | null | undefined): ReceiptConfig {
  const d = DEFAULT_RECEIPT_CONFIG;
  if (!p) return d;
  return {
    ...d,
    ...p,
    show: { ...d.show, ...(p.show ?? {}) },
    labels: { ...d.labels, ...(p.labels ?? {}) },
    sectionOrder: normalizeSectionOrder(p.sectionOrder),
  };
}

export interface SalesReport {
  from: string; // ISO awal rentang
  to: string; // ISO akhir rentang
  salesCount: number; // jumlah transaksi
  revenue: number; // total penjualan (Rupiah)
  itemsSold: number; // total item terjual (qty)
  estProfit: number; // estimasi laba kotor (harga jual - harga beli saat ini)
  byMethod: { method: PayMethod; amount: number; count: number }[];
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
  productSales: { productId: string; name: string; qty: number; revenue: number }[]; // semua produk terjual (urut qty desc)
  daily: { date: string; revenue: number; count: number }[]; // per hari dlm rentang
  recent: { number: string; at: string; total: number }[]; // transaksi terbaru
}
