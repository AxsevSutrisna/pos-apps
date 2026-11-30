// Antarmuka repository (port): satu pintu akses data. Implementasi dipilih runtime
// lewat getRepo() — SQLite (sqlite-repo) di aplikasi Tauri, mock in-memory di browser.
// UI & fitur bergantung pada antarmuka ini, bukan implementasinya.

import type { CartLine } from "@/domain/cart";
import type {
  CustomerGroup,
  PayMethod,
  Permission,
  PrinterConfig,
  ProductWithVariants,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseRow,
  Role,
  Sale,
  SalesReport,
  StockLedgerRow,
  StockOpnameRow,
  StockTransferRow,
  StoreInfo,
  Supplier,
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
  barcode?: string;
  openingStock?: number;
}

/** Varian baru di bawah sebuah produk. */
export interface NewVariantInput {
  name: string;
  sku?: string;
  barcode?: string;
  costPrice: number;
  sellPrice: number;
  openingStock?: number;
}

/** Perubahan varian (field yang di-undefined tidak diubah). */
export interface UpdateVariantInput {
  id: string;
  name?: string;
  sku?: string | null;
  barcode?: string | null;
  costPrice?: number;
  sellPrice?: number;
  isActive?: boolean;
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
}

export interface CreatePurchaseInput {
  supplierId?: string | null;
  note?: string;
  userId?: string;
  purchaseOrderId?: string | null; // bila penerimaan berasal dari sebuah PO
  items: PurchaseLineInput[];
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
  note?: string;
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
  // --- Varian (fondasi P1 multi-varian) ---
  listCatalog(): Promise<ProductWithVariants[]>;
  findVariantByCode(code: string): Promise<VariantRow | null>;
  createVariant(productId: string, input: NewVariantInput): Promise<string>;
  updateVariant(input: UpdateVariantInput): Promise<void>;
  deleteVariant(id: string): Promise<void>;
  adjustVariantStock(variantId: string, delta: number, note?: string): Promise<void>;
  listStockLedger(limit?: number): Promise<StockLedgerRow[]>;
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
    prices: { groupId: string; unitName: string; price: number }[],
  ): Promise<void>;
  createSale(input: CreateSaleInput): Promise<SaleWithItems>;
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
