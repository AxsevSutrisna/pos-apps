// Logika keranjang & perhitungan harga — FUNGSI MURNI (tanpa DB, mudah diuji).
// Semua nilai uang dalam Int Rupiah. (Dipindahkan dari versi Next.js tanpa perubahan.)

export interface CartLine {
  productId: string;
  variantId: string; // varian yang dijual (unit stok sebenarnya)
  name: string;
  price: number; // harga per satuan TERJUAL (Rupiah)
  qty: number; // jumlah dalam satuan terjual
  unitName: string; // satuan terjual (mis. "pcs", "karton")
  unitFactor: number; // satuan dasar per 1 satuan terjual (≥1)
  discount?: number; // diskon total untuk baris ini (Rupiah)
  taxRate?: number; // 0.11 = 11%
}

export interface CartTotals {
  subtotal: number; // sebelum diskon & pajak
  discount: number; // total diskon (baris + nota)
  tax: number; // total pajak
  total: number; // yang harus dibayar
}

/** Total satu baris setelah diskon baris (tak boleh negatif). */
export function lineTotal(line: CartLine): number {
  const gross = line.price * line.qty;
  const disc = Math.min(line.discount ?? 0, gross);
  return gross - disc;
}

/** Hitung ringkasan nota. Pajak dihitung per baris atas nilai setelah diskon baris. */
export function calcTotals(lines: CartLine[], orderDiscount = 0): CartTotals {
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const lineDiscounts = lines.reduce(
    (s, l) => s + Math.min(l.discount ?? 0, l.price * l.qty),
    0,
  );
  const discount = lineDiscounts + Math.max(0, orderDiscount);
  const tax = lines.reduce(
    (s, l) => s + Math.round(lineTotal(l) * (l.taxRate ?? 0)),
    0,
  );
  const total = Math.max(0, subtotal - discount + tax);
  return { subtotal, discount, tax, total };
}

/** Kembalian = dibayar - total (tak boleh negatif). */
export function changeFor(total: number, paid: number): number {
  return Math.max(0, paid - total);
}
