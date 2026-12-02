// Cadangan & pulihkan database lokal — jembatan UI ke command Rust lewat repo.
// Pemilihan berkas memakai dialog plugin Tauri; hanya berjalan di desktop.

import { getRepo, isTauri } from "@/data/repo";

/**
 * Buat cadangan: buka dialog "Simpan sebagai" lalu salin DB ke sana.
 * Mengembalikan path tujuan, atau null bila dialog dibatalkan.
 */
export async function backupDatabase(): Promise<string | null> {
  if (!isTauri()) throw new Error("Cadangan data hanya tersedia di aplikasi desktop");
  const { save } = await import("@tauri-apps/plugin-dialog");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const path = await save({
    defaultPath: `pos-backup-${stamp}.db`,
    filters: [{ name: "Database", extensions: ["db"] }],
  });
  if (!path) return null;
  const repo = await getRepo();
  await repo.backupDatabase(path);
  return path;
}

/**
 * Pulihkan: buka dialog "Buka" untuk memilih berkas cadangan lalu ganti isi DB.
 * Mengembalikan true bila dipulihkan, false bila dialog dibatalkan.
 * Pemanggil WAJIB me-reload aplikasi setelah true agar data termuat ulang.
 */
export async function restoreDatabase(): Promise<boolean> {
  if (!isTauri()) throw new Error("Pulihkan data hanya tersedia di aplikasi desktop");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: false,
    filters: [{ name: "Database", extensions: ["db"] }],
  });
  if (!selected || typeof selected !== "string") return false;
  const repo = await getRepo();
  await repo.restoreDatabase(selected);
  return true;
}
