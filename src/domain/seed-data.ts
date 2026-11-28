import type { StoreInfo } from "./types";

// Data awal/demo — satu sumber kebenaran, dipakai mock repo (browser dev)
// maupun seed SQLite (aplikasi desktop Tauri).

export interface SeedProduct {
  name: string;
  sku: string;
  barcode: string;
  cost: number;
  sell: number;
  stock: number;
  unit?: string;
  taxRate?: number;
}

export const SEED_STORE: StoreInfo = {
  name: "Toko Serba Ada",
  address: "Jl. Merdeka No. 10, Jakarta",
  phone: "0812-3456-7890",
};

export interface SeedUser {
  name: string;
  username: string;
  roleName: string; // merujuk ke salah satu DEFAULT_ROLES (lihat domain/rbac.ts)
  pin: string; // PIN mentah hanya di seed; repo menyimpannya sebagai hash
}

// Pengguna demo (ganti PIN di produksi!).
export const DEMO_USERS: SeedUser[] = [
  { name: "Super Admin", username: "superadmin", roleName: "Superadmin", pin: "4321" },
  { name: "Pemilik Toko", username: "owner", roleName: "Owner", pin: "1234" },
  { name: "Admin Toko", username: "admin", roleName: "Admin", pin: "1111" },
  { name: "Kasir 1", username: "kasir", roleName: "Kasir", pin: "0000" },
];

export const SEED_CATALOG: Record<string, SeedProduct[]> = {
  Minuman: [
    { name: "Air Mineral 600ml", sku: "MNM-001", barcode: "8991001000013", cost: 2000, sell: 3500, stock: 48 },
    { name: "Teh Kotak 300ml", sku: "MNM-002", barcode: "8991001000020", cost: 3200, sell: 5000, stock: 36 },
    { name: "Kopi Sachet 20g", sku: "MNM-003", barcode: "8991001000037", cost: 1200, sell: 2000, stock: 100 },
    { name: "Susu UHT Coklat 250ml", sku: "MNM-004", barcode: "8991001000044", cost: 4500, sell: 6500, stock: 24 },
  ],
  Makanan: [
    { name: "Mie Instan Goreng", sku: "MKN-001", barcode: "8992002000016", cost: 2600, sell: 3500, stock: 60 },
    { name: "Biskuit Coklat 120g", sku: "MKN-002", barcode: "8992002000023", cost: 5000, sell: 7500, stock: 30 },
    { name: "Roti Tawar", sku: "MKN-003", barcode: "8992002000030", cost: 11000, sell: 15000, stock: 12 },
    { name: "Snack Kentang 68g", sku: "MKN-004", barcode: "8992002000047", cost: 6500, sell: 9000, stock: 28 },
  ],
  "Alat Tulis": [
    { name: "Pulpen Hitam", sku: "ATK-001", barcode: "8993003000019", cost: 1500, sell: 3000, stock: 80 },
    { name: "Buku Tulis 38 lembar", sku: "ATK-002", barcode: "8993003000026", cost: 2800, sell: 4500, stock: 50 },
    { name: "Penghapus", sku: "ATK-003", barcode: "8993003000033", cost: 1000, sell: 2000, stock: 40 },
  ],
  "Kebutuhan Rumah": [
    { name: "Sabun Mandi Batang", sku: "RMH-001", barcode: "8994004000012", cost: 2800, sell: 4000, stock: 45 },
    { name: "Pasta Gigi 75g", sku: "RMH-002", barcode: "8994004000029", cost: 7000, sell: 10000, stock: 30 },
    { name: "Sampo Sachet", sku: "RMH-003", barcode: "8994004000036", cost: 700, sell: 1500, stock: 120 },
    { name: "Tisu Wajah 250s", sku: "RMH-004", barcode: "8994004000043", cost: 9000, sell: 13000, stock: 18 },
  ],
};
