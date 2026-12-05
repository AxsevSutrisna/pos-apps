import { describe, it, expect } from "vitest";
import { resolveUnitPrice } from "./pricing";
import type { VariantPriceOverride } from "./types";

const prices: VariantPriceOverride[] = [
  { groupId: "grp-umum", unitName: "pcs", minQty: 1, price: 5_000 },
  { groupId: "grp-umum", unitName: "pcs", minQty: 12, price: 4_500 },
  { groupId: "grp-umum", unitName: "karton", minQty: 1, price: 100_000 },
  { groupId: "grp-grosir", unitName: "pcs", minQty: 1, price: 4_800 },
];

const variant = { sellPrice: 5_000, prices };

describe("pricing / resolveUnitPrice", () => {
  it("memakai override dasar saat qty kecil", () => {
    expect(resolveUnitPrice(variant, "pcs", 1, "grp-umum", 1)).toBe(5_000);
  });

  it("memilih qty-break tertinggi yang memenuhi qty", () => {
    expect(resolveUnitPrice(variant, "pcs", 1, "grp-umum", 12)).toBe(4_500);
    expect(resolveUnitPrice(variant, "pcs", 1, "grp-umum", 50)).toBe(4_500);
  });

  it("menghormati grup & satuan yang cocok", () => {
    expect(resolveUnitPrice(variant, "karton", 24, "grp-umum", 1)).toBe(100_000);
    expect(resolveUnitPrice(variant, "pcs", 1, "grp-grosir", 1)).toBe(4_800);
  });

  it("fallback ke harga retail x faktor bila tak ada override", () => {
    expect(resolveUnitPrice({ sellPrice: 5_000, prices: [] }, "karton", 24, "grp-umum", 1)).toBe(
      120_000,
    );
  });
});
