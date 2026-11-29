import type { Permission } from "./types";

// Katalog permission (di-seed ke tabel Permission). `module` untuk pengelompokan di UI.
// Konvensi key: "<modul>.<aksi>" agar mudah diperluas.
export const PERMISSIONS: Permission[] = [
  { key: "pos.use", label: "Gunakan Kasir / POS", module: "Kasir" },
  { key: "produk.view", label: "Lihat Produk & Stok", module: "Produk & Stok" },
  { key: "produk.manage", label: "Kelola produk & sesuaikan stok", module: "Produk & Stok" },
  { key: "pembelian.manage", label: "Kelola pembelian / penerimaan barang", module: "Produk & Stok" },
  { key: "laporan.view", label: "Lihat Laporan", module: "Laporan" },
  { key: "pengaturan.manage", label: "Kelola pengaturan toko & printer", module: "Pengaturan" },
  { key: "users.manage", label: "Kelola Pengguna", module: "Administrasi" },
  { key: "roles.manage", label: "Kelola Peran & Hak Akses", module: "Administrasi" },
];

export interface RoleSeed {
  name: string;
  isSuperadmin: boolean;
  isSystem: boolean;
  permissions: string[]; // diabaikan bila isSuperadmin (bypass)
}

// Peran bawaan + permission default-nya.
export const DEFAULT_ROLES: RoleSeed[] = [
  { name: "Superadmin", isSuperadmin: true, isSystem: true, permissions: [] },
  {
    name: "Owner",
    isSuperadmin: false,
    isSystem: true,
    permissions: [
      "pos.use",
      "produk.view",
      "produk.manage",
      "pembelian.manage",
      "laporan.view",
      "pengaturan.manage",
      "users.manage",
    ],
  },
  {
    name: "Admin",
    isSuperadmin: false,
    isSystem: true,
    permissions: ["pos.use", "produk.view", "produk.manage", "pembelian.manage", "laporan.view"],
  },
  { name: "Kasir", isSuperadmin: false, isSystem: true, permissions: ["pos.use"] },
];

/** Cek apakah user punya sebuah permission. Superadmin selalu true (bypass). */
export function userCan(
  user: { isSuperadmin: boolean; permissions: string[] } | null | undefined,
  key: string,
): boolean {
  if (!user) return false;
  return user.isSuperadmin || user.permissions.includes(key);
}
