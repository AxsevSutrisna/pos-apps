import type { VariantRow } from "@/domain/types";

export const uid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

// Id gudang default dari migrasi 0004 (dipakai saat belum ada pilihan gudang).
export const DEFAULT_WAREHOUSE_ID = "wh-default";

// Baris varian terhitung (alias kolom seragam agar satu mapper dipakai ulang).
export interface VariantDbRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  categoryName: string | null;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: number;
  minStock: number;
  stock: number;
}

export function toVariantRow(r: VariantDbRow): VariantRow {
  return {
    id: r.variantId,
    productId: r.productId,
    productName: r.productName,
    variantName: r.variantName,
    sku: r.sku,
    barcode: r.barcode,
    unit: r.unit,
    categoryName: r.categoryName,
    costPrice: r.costPrice,
    sellPrice: r.sellPrice,
    taxRate: r.taxRate,
    isActive: !!r.isActive,
    minStock: r.minStock ?? 5,
    stock: r.stock,
    prices: [],
  };
}

// Derived table stok per varian (hindari subquery berkorelasi / N+1).
export const VARIANT_STOCK_JOIN =
  "LEFT JOIN (SELECT variantId, SUM(qty) AS stock FROM StockMovement WHERE variantId IS NOT NULL GROUP BY variantId) st ON st.variantId = v.id";
export function variantStockJoin(warehouseParam?: string): string {
  return warehouseParam
    ? `LEFT JOIN (SELECT variantId, SUM(qty) AS stock FROM StockMovement WHERE variantId IS NOT NULL AND warehouseId = ${warehouseParam} GROUP BY variantId) st ON st.variantId = v.id`
    : VARIANT_STOCK_JOIN;
}
// Barcode tunggal per varian (MIN agar deterministik bila >1).
export const VARIANT_BC_JOIN =
  "LEFT JOIN (SELECT variantId, MIN(code) AS code FROM Barcode WHERE variantId IS NOT NULL GROUP BY variantId) bc ON bc.variantId = v.id";
