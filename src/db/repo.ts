// Antarmuka repository (satu pintu akses data). Implementasinya dipilih saat runtime:
//   - di dalam Tauri  → SQLite (./sqlite) [increment berikutnya]
//   - di browser dev  → mock in-memory (./mock)
// UI selalu memanggil getRepo(), tak peduli implementasinya.

import type { CartLine } from "@/lib/cart";
import type {
  Category,
  PayMethod,
  PrinterConfig,
  Product,
  ProductRow,
  Sale,
  SalesReport,
  StoreInfo,
  User,
} from "./types";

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
  getStockOnHand(productId: string): Promise<number>;
  listProductsWithStock(): Promise<ProductRow[]>;
  getCategories(): Promise<Category[]>;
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
    const mod = await import("./sqlite");
    _repo = await mod.createSqliteRepo();
  } else {
    const mod = await import("./mock");
    _repo = mod.createMockRepo();
  }
  return _repo;
}
