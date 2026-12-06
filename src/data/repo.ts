// Antarmuka repository (port): satu pintu akses data. Implementasi dipilih runtime
// lewat getRepo() — SQLite (sqlite-repo) di aplikasi Tauri, mock in-memory di browser.
// UI & fitur bergantung pada antarmuka ini, bukan implementasinya.

import type { CartLine } from "@/domain/cart";
import type { Promo, PromoKind } from "@/domain/promo";
import type {
  AdjustmentRow,
  Barcode,
  CashMovementType,
  CashSession,
  CashSessionSummary,
  Category,
  Customer,
  AuditLogRow,
  ConsignmentDetail,
  ConsignmentRow,
  ConsignmentStatus,
  CustomerGroup,
  CustomerRow,
  DeadStockRow,
  ExpenseRow,
  HeldSaleRow,
  PayMethod,
  PayablePaymentRow,
  PayableRow,
  PayableStatus,
  ReceivablePaymentRow,
  ReceivableRow,
  ReceivableStatus,
  StockBatchRow,
  Permission,
  PrinterConfig,
  PrintPrefs,
  ProductWithVariants,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseRow,
  ReceiptConfig,
  Role,
  Sale,
  SaleDetail,
  SaleListRow,
  SalesReport,
  ShiftPrefs,
  StockLedgerRow,
  StockOpnameRow,
  StockTransferRow,
  StoreInfo,
  Supplier,
  TaxPrefs,
  User,
  VariantRow,
  Warehouse,
} from "@/domain/types";

export interface NewProductInput {
  name: string;
  sku?: string;
  categoryName?: string;
  unit?: string;
  costPrice: number;
  sellPrice: number;
  taxRate?: number;
  barcode?: string;
  openingStock?: number;
  minStock?: number;
}

/** Perubahan produk induk (field yang di-undefined tidak diubah). */
export interface UpdateProductInput {
  id: string;
  name?: string;
  categoryId?: string | null; // null = tanpa kategori
  unit?: string;
  isActive?: boolean;
}

/** Spesifikasi satu varian untuk pembuatan produk sekaligus (form detail/generator). */
export interface NewVariantSpec {
  name: string;
  sku?: string;
  barcode?: string;
  costPrice: number;
  sellPrice: number;
  taxRate?: number;
  openingStock?: number;
  minStock?: number;
}

/** Buat produk + beberapa varian sekaligus (tanpa memaksa varian "Default"). */
export interface CreateProductFullInput {
  name: string;
  categoryName?: string;
  unit?: string;
  variants: NewVariantSpec[]; // minimal 1
}

/** Varian baru di bawah sebuah produk. */
export interface NewVariantInput {
  name: string;
  sku?: string;
  barcode?: string;
  costPrice: number;
  sellPrice: number;
  taxRate?: number;
  openingStock?: number;
  minStock?: number;
}

/** Perubahan varian (field yang di-undefined tidak diubah). */
export interface UpdateVariantInput {
  id: string;
  name?: string;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  sellPrice?: number;
  taxRate?: number;
  isActive?: boolean;
  minStock?: number;
}

export interface PaymentInput {
  method: PayMethod;
  amount: number;
}

/** Satu baris penerimaan barang (dalam satuan beli yang dipilih). */
export interface PurchaseLineInput {
  variantId: string;
  qty: number; // dalam satuan beli
  unitName: string;
  unitFactor: number; // satuan dasar per 1 satuan beli
  unitCost: number; // harga beli per satuan beli
  batchNo?: string | null; // nomor batch opsional (khusus penerimaan)
  expiryDate?: string | null; // YYYY-MM-DD opsional (khusus penerimaan)
}

export interface CreatePurchaseInput {
  supplierId?: string | null;
  warehouseId?: string; // default wh-default bila tak diisi
  note?: string;
  userId?: string;
  purchaseOrderId?: string | null; // bila penerimaan berasal dari sebuah PO
  items: PurchaseLineInput[];
  // Pembelian kredit/tempo (hutang supplier). Default CASH (lunas).
  paymentType?: "CASH" | "CREDIT";
  downPayment?: number; // uang muka opsional saat kredit (sisanya jadi hutang)
  dueDate?: string | null; // YYYY-MM-DD jatuh tempo opsional
}

/** Satu baris hitung fisik stok opname (dalam satuan dasar). */
export interface OpnameLineInput {
  variantId: string;
  countedQty: number;
}

export interface PostOpnameInput {
  note?: string;
  userId?: string;
  items: OpnameLineInput[];
}

/** Satu baris transfer antar gudang (satuan pindah). */
export interface TransferLineInput {
  variantId: string;
  qty: number;
  unitName: string;
  unitFactor: number;
}

export interface CreateTransferInput {
  fromWarehouseId: string;
  toWarehouseId: string;
  note?: string;
  userId?: string;
  items: TransferLineInput[];
}

export interface CreateSaleInput {
  items: CartLine[];
  orderDiscount?: number;
  payments: PaymentInput[];
  cashierId?: string;
  warehouseId?: string; // default wh-default bila tak diisi
  note?: string;
  customerId?: string | null; // bila diisi & pembayaran < total → sisanya jadi piutang
}

/** Tahan keranjang (open bill) — disimpan utuh untuk dipanggil lagi nanti. */
export interface HoldSaleInput {
  label?: string | null; // nama pelanggan/meja (opsional)
  groupId: string; // tingkat harga aktif saat ditahan
  orderDiscount?: number; // diskon nota dalam Rupiah (opsional)
  note?: string | null;
  cashierId?: string | null;
  items: CartLine[];
}

/** Data keranjang yang dikembalikan saat memanggil transaksi tertahan. */
export interface HeldSaleData {
  groupId: string;
  orderDiscount: number;
  note: string | null;
  lines: CartLine[];
}

/** Satu baris retur penjualan (sebagian item dari nota asal). */
export interface SaleReturnLineInput {
  saleItemId: string; // id SaleItem pada nota asal
  qty: number; // qty yang diretur (> 0, dalam satuan terjual)
}

export interface CreateSaleReturnInput {
  originalSaleId: string;
  items: SaleReturnLineInput[];
  method: PayMethod; // metode pengembalian dana
  reason?: string;
  cashierId?: string | null;
}

// --- Shift / sesi kas ---
export interface OpenCashSessionInput {
  openingFloat: number;
  userId?: string | null;
  note?: string | null;
}
export interface AddCashMovementInput {
  type: CashMovementType;
  amount: number;
  note?: string | null;
  userId?: string | null;
}
export interface CloseCashSessionInput {
  countedCash: number;
  note?: string | null;
  userId?: string | null;
}

// --- Pelanggan / piutang / pengeluaran ---
export interface NewCustomerInput {
  name: string;
  phone?: string | null;
  address?: string | null;
  note?: string | null;
}
export interface UpdateCustomerInput {
  id: string;
  name?: string;
  phone?: string | null;
  address?: string | null;
  note?: string | null;
  isActive?: boolean;
}
export interface PayReceivableInput {
  receivableId: string;
  amount: number;
  method: PayMethod;
  userId?: string | null;
  note?: string | null;
}
export interface PaySupplierInput {
  payableId: string;
  amount: number;
  method: PayMethod;
  userId?: string | null;
  note?: string | null;
}
export interface NewExpenseInput {
  amount: number;
  category?: string | null;
  note?: string | null;
  at?: string;
  userId?: string | null;
}
export interface AuditEntryInput {
  userId?: string | null;
  userName?: string | null;
  action: string;
  detail?: string | null;
  refType?: string | null;
  refId?: string | null;
  approvedBy?: string | null;
}
export interface ConsignmentLineInput {
  variantId: string;
  qty: number; // satuan dasar
  unitPrice: number; // harga titip per unit (dibayar ke consignor bila terjual)
}
export interface CreateConsignmentInput {
  supplierId: string; // consignor wajib
  warehouseId?: string;
  note?: string;
  userId?: string;
  items: ConsignmentLineInput[];
}
export interface SettleConsignmentInput {
  id: string;
  userId?: string | null;
  dueDate?: string | null; // jatuh tempo hutang hasil penjualan konsinyasi
  returns: { itemId: string; returnedQty: number }[];
}
export interface NewPromoInput {
  name: string;
  kind: PromoKind;
  value: number;
  minSpend?: number;
  maxDiscount?: number;
  code?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  daysOfWeek?: number[];
  startTime?: string | null;
  endTime?: string | null;
  priority?: number;
  isActive?: boolean;
  // BUY_X_GET_Y
  buyVariantId?: string | null;
  buyQty?: number;
  getVariantId?: string | null;
  getQty?: number;
  getDiscountPct?: number;
}
export interface UpdatePromoInput extends Partial<NewPromoInput> {
  id: string;
}
export interface NewBatchInput {
  variantId: string;
  batchNo?: string | null;
  expiryDate?: string | null; // YYYY-MM-DD
  qty: number;
  note?: string | null;
}

export interface SaleWithItems extends Sale {
  items: {
    name: string;
    qty: number;
    price: number;
    lineTotal: number;
  }[];
  paymentList: { method: PayMethod; amount: number }[];
}

// ---- RBAC ----

export interface RoleWithPermissions extends Role {
  permissions: string[]; // key permission
}

export interface SaveRoleInput {
  name: string;
  permissions: string[];
}

export interface NewUserInput {
  name: string;
  username: string;
  pin: string;
  roleId: string;
}

export interface UpdateUserInput {
  id: string;
  name?: string;
  roleId?: string;
  isActive?: boolean;
  pin?: string; // bila diisi → reset PIN
}

export interface Repo {
  createProduct(input: NewProductInput): Promise<string>;
  createProductWithVariants(input: CreateProductFullInput): Promise<string>;
  updateProduct(input: UpdateProductInput): Promise<void>;
  // Kategori (entitas terkelola)
  listCategories(): Promise<Category[]>;
  createCategory(name: string): Promise<string>;
  updateCategory(id: string, name: string): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  // --- Varian (fondasi P1 multi-varian) ---
  listCatalog(warehouseId?: string): Promise<ProductWithVariants[]>;
  findVariantByCode(code: string, warehouseId?: string): Promise<VariantRow | null>;
  createVariant(productId: string, input: NewVariantInput): Promise<string>;
  updateVariant(input: UpdateVariantInput): Promise<void>;
  /** Arsipkan varian (soft-delete bila sudah dipakai; hapus bila belum). */
  deleteVariant(id: string): Promise<void>;
  // Barcode ganda per varian (1 varian bisa punya >1 barcode).
  listVariantBarcodes(variantId: string): Promise<Barcode[]>;
  addVariantBarcode(variantId: string, code: string): Promise<string>;
  removeVariantBarcode(id: string): Promise<void>;
  adjustVariantStock(variantId: string, delta: number, note?: string, reason?: string): Promise<void>;
  listStockLedger(limit?: number): Promise<StockLedgerRow[]>;
  /** Riwayat mutasi stok satu produk (untuk panel detail). */
  listProductLedger(productId: string, limit?: number): Promise<StockLedgerRow[]>;
  /** Penyesuaian manual (ADJUSTMENT) untuk laporan susut. */
  listAdjustments(limit?: number): Promise<AdjustmentRow[]>;
  // Stok opname (hitung fisik → posting selisih)
  postOpname(input: PostOpnameInput): Promise<{ id: string; number: string; changed: number }>;
  listOpnames(limit?: number): Promise<StockOpnameRow[]>;
  // Gudang & transfer antar gudang
  listWarehouses(): Promise<Warehouse[]>;
  createWarehouse(name: string): Promise<string>;
  stockByWarehouse(warehouseId: string): Promise<{ variantId: string; stock: number }[]>;
  createTransfer(input: CreateTransferInput): Promise<{ id: string; number: string }>;
  listTransfers(limit?: number): Promise<StockTransferRow[]>;
  // Satuan transaksi (konversi): dasar + alternatif per produk.
  addProductUnit(productId: string, input: { name: string; factor: number }): Promise<string>;
  deleteProductUnit(id: string): Promise<void>;
  // Harga grosir / tingkat harga (P2b)
  listCustomerGroups(): Promise<CustomerGroup[]>;
  createCustomerGroup(name: string): Promise<string>;
  setVariantPrices(
    variantId: string,
    prices: { groupId: string; unitName: string; minQty: number; price: number }[],
  ): Promise<void>;
  createSale(input: CreateSaleInput): Promise<SaleWithItems>;
  // --- Tahan transaksi (open bill) ---
  holdSale(input: HoldSaleInput): Promise<string>;
  listHeldSales(): Promise<HeldSaleRow[]>;
  getHeldSale(id: string): Promise<HeldSaleData | null>;
  deleteHeldSale(id: string): Promise<void>;
  // --- Riwayat & koreksi penjualan (void / retur) ---
  listSales(opts?: { fromISO?: string; toISO?: string; limit?: number; customerId?: string }): Promise<SaleListRow[]>;
  getSaleDetail(id: string): Promise<SaleDetail | null>;
  /** Batalkan transaksi COMPLETED: status→VOID + stok dikembalikan. */
  voidSale(id: string, reason?: string): Promise<void>;
  /** Retur sebagian item: catat nota RETURNED (nilai negatif) + stok kembali. */
  createSaleReturn(input: CreateSaleReturnInput): Promise<{ id: string; number: string; total: number }>;
  // --- Shift / sesi kas ---
  openCashSession(input: OpenCashSessionInput): Promise<string>;
  /** Sesi kas yang sedang OPEN (dengan rekap langsung), atau null bila tak ada. */
  getActiveCashSession(): Promise<CashSessionSummary | null>;
  addCashMovement(input: AddCashMovementInput): Promise<void>;
  closeCashSession(input: CloseCashSessionInput): Promise<void>;
  listCashSessions(limit?: number): Promise<CashSession[]>;
  getCashSessionSummary(id: string): Promise<CashSessionSummary | null>;
  // --- Pelanggan (CRM) ---
  listCustomers(query?: string): Promise<CustomerRow[]>;
  createCustomer(input: NewCustomerInput): Promise<string>;
  updateCustomer(input: UpdateCustomerInput): Promise<void>;
  getCustomer(id: string): Promise<Customer | null>;
  // --- Piutang (kasbon) ---
  listReceivables(opts?: { customerId?: string; status?: ReceivableStatus }): Promise<ReceivableRow[]>;
  listReceivablePayments(receivableId: string): Promise<ReceivablePaymentRow[]>;
  payReceivable(input: PayReceivableInput): Promise<void>;
  // --- Hutang supplier (accounts payable) ---
  listPayables(opts?: { supplierId?: string; status?: PayableStatus }): Promise<PayableRow[]>;
  listPayablePayments(payableId: string): Promise<PayablePaymentRow[]>;
  paySupplier(input: PaySupplierInput): Promise<void>;
  // --- Jejak audit & persetujuan manajer ---
  logAudit(entry: AuditEntryInput): Promise<void>;
  listAuditLogs(opts?: {
    limit?: number;
    action?: string;
    fromISO?: string;
    toISO?: string;
  }): Promise<AuditLogRow[]>;
  /** Verifikasi PIN manajer (superadmin / punya izin pengaturan). Null bila gagal. */
  verifyManagerPin(pin: string): Promise<{ id: string; name: string } | null>;
  // --- Konsinyasi / titip jual ---
  listConsignments(opts?: { status?: ConsignmentStatus }): Promise<ConsignmentRow[]>;
  getConsignment(id: string): Promise<ConsignmentDetail | null>;
  createConsignment(input: CreateConsignmentInput): Promise<{ id: string; number: string }>;
  settleConsignment(input: SettleConsignmentInput): Promise<void>;
  // --- Promo (diskon otomatis & voucher) ---
  listPromos(opts?: { activeOnly?: boolean }): Promise<Promo[]>;
  createPromo(input: NewPromoInput): Promise<string>;
  updatePromo(input: UpdatePromoInput): Promise<void>;
  deletePromo(id: string): Promise<void>;
  // --- Stok mati (slow-moving): stok > 0 tanpa penjualan dalam N hari ---
  listDeadStock(opts?: { days?: number }): Promise<DeadStockRow[]>;
  // --- Pengeluaran operasional ---
  listExpenses(opts?: { fromISO?: string; toISO?: string; limit?: number }): Promise<ExpenseRow[]>;
  createExpense(input: NewExpenseInput): Promise<string>;
  deleteExpense(id: string): Promise<void>;
  expensesTotal(fromISO: string, toISO: string): Promise<number>;
  // --- Batch & kedaluwarsa ---
  addStockBatch(input: NewBatchInput): Promise<string>;
  listBatches(opts?: { variantId?: string; limit?: number }): Promise<StockBatchRow[]>;
  deleteBatch(id: string): Promise<void>;
  // --- Cadangan & pulihkan database (desktop) ---
  backupDatabase(dest: string): Promise<void>;
  restoreDatabase(src: string): Promise<void>;
  // --- Pembelian (P2) ---
  listSuppliers(): Promise<Supplier[]>;
  createSupplier(input: { name: string; phone?: string; address?: string }): Promise<string>;
  createPurchase(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }>;
  listPurchases(limit?: number): Promise<PurchaseRow[]>;
  /** Pengeluaran pembelian NETO dalam rentang (pembelian − retur). */
  purchasesTotal(fromISO: string, toISO: string): Promise<number>;
  // Retur pembelian (barang keluar ke supplier + koreksi HPP)
  createPurchaseReturn(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }>;
  listPurchaseReturns(limit?: number): Promise<PurchaseRow[]>;
  // Purchase Order (pesanan sebelum terima)
  createPurchaseOrder(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }>;
  listPurchaseOrders(limit?: number): Promise<PurchaseOrderRow[]>;
  getPurchaseOrder(id: string): Promise<PurchaseOrderDetail | null>;
  cancelPurchaseOrder(id: string): Promise<void>;
  getStore(): Promise<StoreInfo>;
  setStore(info: StoreInfo): Promise<void>;
  getPrinterConfig(): Promise<PrinterConfig | null>;
  setPrinterConfig(cfg: PrinterConfig | null): Promise<void>;
  getReceiptConfig(): Promise<ReceiptConfig>;
  setReceiptConfig(cfg: ReceiptConfig): Promise<void>;
  getPrintPrefs(): Promise<PrintPrefs>;
  setPrintPrefs(prefs: PrintPrefs): Promise<void>;
  getTaxPrefs(): Promise<TaxPrefs>;
  setTaxPrefs(prefs: TaxPrefs): Promise<void>;
  getShiftPrefs(): Promise<ShiftPrefs>;
  setShiftPrefs(prefs: ShiftPrefs): Promise<void>;
  getSalesReport(fromISO: string, toISO: string): Promise<SalesReport>;
  listUsers(): Promise<User[]>;
  login(username: string, pin: string): Promise<User | null>;
  // RBAC
  listPermissions(): Promise<Permission[]>;
  listRoles(): Promise<RoleWithPermissions[]>;
  createRole(input: SaveRoleInput): Promise<string>;
  updateRole(id: string, input: SaveRoleInput): Promise<void>;
  deleteRole(id: string): Promise<void>;
  createUser(input: NewUserInput): Promise<string>;
  updateUser(input: UpdateUserInput): Promise<void>;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Cache PROMISE-nya (bukan hasil), agar pemanggil bersamaan — mis. efek yang
// dipanggil dua kali oleh React StrictMode saat dev — berbagi SATU inisialisasi.
// Tanpa ini, dua createSqliteRepo() berjalan paralel dan saling mengunci DB
// (SQLite single-writer) saat seed → salah satu gagal.
let _repoPromise: Promise<Repo> | null = null;

export function getRepo(): Promise<Repo> {
  if (!_repoPromise) {
    _repoPromise = (async () => {
      if (isTauri()) {
        const mod = await import("./sqlite-repo");
        return mod.createSqliteRepo();
      }
      const mod = await import("./mock-repo");
      return mod.createMockRepo();
    })().catch((e) => {
      _repoPromise = null; // izinkan percobaan ulang bila init gagal
      throw e;
    });
  }
  return _repoPromise;
}
