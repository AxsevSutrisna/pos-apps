// Antarmuka repository (port): satu pintu akses data. Implementasi dipilih runtime
// lewat getRepo() — SQLite (sqlite-repo) di aplikasi Tauri, mock in-memory di browser.
// UI & fitur bergantung pada antarmuka ini, bukan implementasinya.

import type { CartLine } from "@/domain/cart";
import type {
  PayMethod,
  Permission,
  PrinterConfig,
  ProductWithVariants,
  PurchaseRow,
  Role,
  Sale,
  SalesReport,
  StockLedgerRow,
  StoreInfo,
  Supplier,
  User,
  VariantRow,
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
  items: PurchaseLineInput[];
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
  // Satuan transaksi (konversi): dasar + alternatif per produk.
  addProductUnit(productId: string, input: { name: string; factor: number }): Promise<string>;
  deleteProductUnit(id: string): Promise<void>;
  createSale(input: CreateSaleInput): Promise<SaleWithItems>;
  // --- Pembelian (P2) ---
  listSuppliers(): Promise<Supplier[]>;
  createSupplier(input: { name: string; phone?: string; address?: string }): Promise<string>;
  createPurchase(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }>;
  listPurchases(limit?: number): Promise<PurchaseRow[]>;
  purchasesTotal(fromISO: string, toISO: string): Promise<number>;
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
