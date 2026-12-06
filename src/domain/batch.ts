// FEFO (First Expired, First Out) "ringan" — FUNGSI MURNI.
//
// Model: StockBatch bersifat catatan penerimaan (qty diterima). Stok sebenarnya
// dilacak per-varian lewat StockMovement. Daripada memotong batch saat tiap
// penjualan (butuh transaksi atomik & rawan drift), kita REKONSILIASI saat baca:
// bila total qty batch > stok terkini varian, selisihnya dianggap sudah terjual
// dan dipotong dari batch yang kedaluwarsa paling dekat lebih dulu (FEFO).
// Hasilnya bebas drift karena selalu diturunkan dari stok terkini.

export interface BatchLike {
  id: string;
  expiryDate: string | null; // YYYY-MM-DD
  qty: number; // qty diterima (satuan dasar)
  createdAt: string; // ISO
}

/** Urutan FEFO: kedaluwarsa terdekat dulu (tanpa tanggal di akhir), lalu createdAt. */
export function sortFefo<T extends BatchLike>(batches: T[]): T[] {
  return [...batches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) {
      if (a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
    } else if (a.expiryDate) return -1;
    else if (b.expiryDate) return 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

/**
 * Sisa efektif tiap batch (Map id→sisa) berdasarkan stok terkini varian.
 * Qty batch yang melebihi stok dianggap terpakai, dipotong FEFO dari yang paling
 * dekat kedaluwarsa. Bila stok ≥ total batch, semua batch utuh (ada stok non-batch).
 */
export function fefoRemaining(batches: BatchLike[], stock: number): Map<string, number> {
  const sorted = sortFefo(batches);
  const total = sorted.reduce((s, b) => s + Math.max(0, b.qty), 0);
  let consumed = Math.max(0, total - Math.max(0, stock));
  const out = new Map<string, number>();
  for (const b of sorted) {
    const q = Math.max(0, b.qty);
    const take = Math.min(consumed, q);
    out.set(b.id, q - take);
    consumed -= take;
  }
  return out;
}
