// Hash & verifikasi PIN kasir memakai scrypt bawaan Node (node:crypto).
// Tanpa dependensi eksternal → aman untuk mode offline/local-first.
// Format tersimpan di kolom User.pinHash: "scrypt$<saltHex>$<hashHex>".
//
// Catatan: TIDAK meng-import "server-only" agar helper ini tetap bisa dipakai
// dari skrip Node biasa (mis. prisma/seed.ts yang dijalankan via tsx).

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEY_LEN = 64;

/** Buat hash dari PIN mentah. Panggil saat membuat/mengubah PIN pengguna. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, KEY_LEN);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Cek PIN mentah terhadap hash tersimpan. Aman dari timing attack. */
export function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (expected.length === 0) return false;

  const actual = scryptSync(pin, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
