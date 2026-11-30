import type { VariantPriceOverride } from "./types";

/**
 * Harga jual efektif per satuan terjual untuk sebuah grup pelanggan.
 * Pakai override (varian, grup, satuan) bila ada; kalau tidak, fallback ke
 * harga retail dasar × faktor satuan. FUNGSI MURNI.
 */
export function resolveUnitPrice(
  variant: { sellPrice: number; prices: VariantPriceOverride[] },
  unitName: string,
  factor: number,
  groupId: string,
): number {
  const o = variant.prices.find((p) => p.groupId === groupId && p.unitName === unitName);
  return o ? o.price : variant.sellPrice * factor;
}
