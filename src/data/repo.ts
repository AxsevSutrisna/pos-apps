// Antarmuka repository (port): satu pintu akses data. Implementasi dipilih runtime
// lewat getRepo() — SQLite (sqlite-repo) di aplikasi Tauri, mock in-memory di browser.
// UI & fitur bergantung pada antarmuka ini, bukan implementasinya.

import type { CartLine } from "@/domain/cart";
import type {
  PayMethod,
  PrinterConfig,
  Product,
  ProductRow,
  Sale,
  SalesReport,
  StoreInfo,
  User,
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

export interface PaymentInput {
  method: PayMethod;
  amount: number;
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

export interface Repo {
  findProductByCode(code: string): Promise<Product | null>;
  listProductsWithStock(): Promise<ProductRow[]>;
  createProduct(input: NewProductInput): Promise<string>;
  adjustStock(productId: string, delta: number, note?: string): Promise<void>;
  createSale(input: CreateSaleInput): Promise<SaleWithItems>;
  getStore(): Promise<StoreInfo>;
  setStore(info: StoreInfo): Promise<void>;
  getPrinterConfig(): Promise<PrinterConfig | null>;
  setPrinterConfig(cfg: PrinterConfig | null): Promise<void>;
  getSalesReport(fromISO: string, toISO: string): Promise<SalesReport>;
  listUsers(): Promise<User[]>;
  login(username: string, pin: string): Promise<User | null>;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let _repo: Repo | null = null;

export async function getRepo(): Promise<Repo> {
  if (_repo) return _repo;
  if (isTauri()) {
    const mod = await import("./sqlite-repo");
    _repo = await mod.createSqliteRepo();
  } else {
    const mod = await import("./mock-repo");
    _repo = mod.createMockRepo();
  }
  return _repo;
}
