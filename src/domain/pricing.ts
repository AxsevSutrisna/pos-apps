import type { VariantPriceOverride } from "./types";

/**
 * Harga jual efektif per satuan terjual untuk sebuah grup pelanggan & kuantitas.
 * Dari override (varian, grup, satuan) ambil tingkat dengan minQty tertinggi yang
 * masih <= qty (harga grosir qty-break). Bila tak ada, fallback ke harga retail
 * dasar × faktor satuan. FUNGSI MURNI.
 */
export function resolveUnitPrice(
  variant: { sellPrice: number; prices: VariantPriceOverride[] },
  unitName: string,
  factor: number,
  groupId: string,
  qty = 1,
): number {
  const matches = variant.prices
    .filter((p) => p.groupId === groupId && p.unitName === unitName && (p.minQty ?? 1) <= qty)
    .sort((a, b) => (b.minQty ?? 1) - (a.minQty ?? 1) || a.price - b.price);
  return matches.length ? matches[0].price : variant.sellPrice * factor;
}
