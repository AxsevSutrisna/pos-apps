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

export interface Barcode {
  id: string;
  code: string;
  productId: string;
}

export type StockMovementType =
  | "SALE"
  | "PURCHASE"
  | "ADJUSTMENT"
  | "RETURN"
  | "OPNAME";

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  qty: number; // + masuk, - keluar
  ref: string | null;
  at: string; // ISO
  userId: string | null;
}

export type PayMethod = "CASH" | "QRIS" | "CARD";

export interface SaleItem {
  id: string;
  saleId: string;
  productId: string;
  name: string;
  qty: number;
  price: number;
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

/** Produk dengan stok terhitung (untuk layar Produk & Stok). */
export interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  categoryName: string | null;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: boolean;
  barcode: string | null;
  stock: number;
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
