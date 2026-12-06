import { describe, expect, it } from "vitest";
import {
  applyVoucher,
  bestAutoPromo,
  isPromoLive,
  promoDiscount,
  type Promo,
  type PromoCartLine,
} from "./promo";

function makePromo(over: Partial<Promo> = {}): Promo {
  return {
    id: over.id ?? "p1",
    name: over.name ?? "Promo",
    kind: over.kind ?? "ORDER_PERCENT",
    value: over.value ?? 10,
    minSpend: over.minSpend ?? 0,
    maxDiscount: over.maxDiscount ?? 0,
    code: over.code ?? null,
    startDate: over.startDate ?? null,
    endDate: over.endDate ?? null,
    daysOfWeek: over.daysOfWeek ?? [],
    startTime: over.startTime ?? null,
    endTime: over.endTime ?? null,
    priority: over.priority ?? 0,
    isActive: over.isActive ?? true,
    createdAt: over.createdAt ?? "2026-01-01T00:00:00.000Z",
    buyVariantId: over.buyVariantId ?? null,
    buyQty: over.buyQty ?? 0,
    getVariantId: over.getVariantId ?? null,
    getQty: over.getQty ?? 0,
    getDiscountPct: over.getDiscountPct ?? 0,
  };
}

function line(variantId: string, price: number, qty: number): PromoCartLine {
  return { variantId, price, qty };
}

// Senin 2026-06-01 pukul 14:30 lokal.
const MON_1430 = new Date(2026, 5, 1, 14, 30);

describe("promoDiscount", () => {
  it("persen dihitung & dibatasi maxDiscount", () => {
    expect(promoDiscount(makePromo({ kind: "ORDER_PERCENT", value: 10 }), 100_000)).toBe(10_000);
    expect(
      promoDiscount(makePromo({ kind: "ORDER_PERCENT", value: 50, maxDiscount: 20_000 }), 100_000),
    ).toBe(20_000);
  });

  it("nominal tetap, tak melebihi belanja", () => {
    expect(promoDiscount(makePromo({ kind: "ORDER_AMOUNT", value: 5_000 }), 100_000)).toBe(5_000);
    expect(promoDiscount(makePromo({ kind: "ORDER_AMOUNT", value: 9_999_999 }), 30_000)).toBe(30_000);
  });

  it("minSpend tidak terpenuhi → 0", () => {
    expect(promoDiscount(makePromo({ value: 10, minSpend: 50_000 }), 40_000)).toBe(0);
    expect(promoDiscount(makePromo({ value: 10, minSpend: 50_000 }), 50_000)).toBe(5_000);
  });
});

describe("isPromoLive (jadwal)", () => {
  it("nonaktif → tidak berlaku", () => {
    expect(isPromoLive(makePromo({ isActive: false }), MON_1430)).toBe(false);
  });

  it("rentang tanggal inklusif", () => {
    const p = makePromo({ startDate: "2026-06-01", endDate: "2026-06-30" });
    expect(isPromoLive(p, MON_1430)).toBe(true);
    expect(isPromoLive(p, new Date(2026, 4, 31, 12, 0))).toBe(false);
    expect(isPromoLive(p, new Date(2026, 6, 1, 12, 0))).toBe(false);
  });

  it("hari dalam minggu", () => {
    expect(isPromoLive(makePromo({ daysOfWeek: [1] }), MON_1430)).toBe(true); // Senin
    expect(isPromoLive(makePromo({ daysOfWeek: [0, 6] }), MON_1430)).toBe(false); // akhir pekan
  });

  it("happy hour (jam)", () => {
    expect(isPromoLive(makePromo({ startTime: "14:00", endTime: "17:00" }), MON_1430)).toBe(true);
    expect(isPromoLive(makePromo({ startTime: "08:00", endTime: "11:00" }), MON_1430)).toBe(false);
  });

  it("happy hour melewati tengah malam", () => {
    const p = makePromo({ startTime: "22:00", endTime: "02:00" });
    expect(isPromoLive(p, new Date(2026, 5, 1, 23, 30))).toBe(true);
    expect(isPromoLive(p, new Date(2026, 5, 1, 1, 0))).toBe(true);
    expect(isPromoLive(p, new Date(2026, 5, 1, 12, 0))).toBe(false);
  });
});

describe("bestAutoPromo", () => {
  it("memilih potongan terbesar & mengabaikan voucher", () => {
    const promos = [
      makePromo({ id: "a", kind: "ORDER_AMOUNT", value: 5_000 }),
      makePromo({ id: "b", kind: "ORDER_PERCENT", value: 10 }), // 10% dari 100k = 10k
      makePromo({ id: "v", kind: "ORDER_AMOUNT", value: 50_000, code: "HEMAT" }), // voucher, diabaikan
    ];
    const best = bestAutoPromo(promos, 100_000, MON_1430);
    expect(best?.promo.id).toBe("b");
    expect(best?.discount).toBe(10_000);
  });

  it("seri potongan → prioritas lebih tinggi menang", () => {
    const promos = [
      makePromo({ id: "a", kind: "ORDER_AMOUNT", value: 5_000, priority: 1 }),
      makePromo({ id: "b", kind: "ORDER_AMOUNT", value: 5_000, priority: 9 }),
    ];
    expect(bestAutoPromo(promos, 100_000, MON_1430)?.promo.id).toBe("b");
  });

  it("tak ada yang memenuhi → null", () => {
    const promos = [makePromo({ minSpend: 999_999 })];
    expect(bestAutoPromo(promos, 10_000, MON_1430)).toBeNull();
  });
});

describe("BXGY (beli-X-gratis/diskon-Y)", () => {
  // Beli 2 gratis 1 untuk varian yang sama (A @10rb).
  const b2g1 = makePromo({
    kind: "BUY_X_GET_Y",
    buyVariantId: "A",
    buyQty: 2,
    getVariantId: "A",
    getQty: 1,
    getDiscountPct: 100,
  });

  it("varian sama: tiap 3 unit → 1 gratis", () => {
    // 3 unit → 1 bundel (beli2+gratis1) → 1 gratis @10rb.
    expect(promoDiscount(b2g1, 30_000, [line("A", 10_000, 3)])).toBe(10_000);
    // 6 unit → 2 gratis.
    expect(promoDiscount(b2g1, 60_000, [line("A", 10_000, 6)])).toBe(20_000);
    // 5 unit → masih 1 bundel (butuh 6 utk 2).
    expect(promoDiscount(b2g1, 50_000, [line("A", 10_000, 5)])).toBe(10_000);
    // 2 unit → belum ada bundel.
    expect(promoDiscount(b2g1, 20_000, [line("A", 10_000, 2)])).toBe(0);
  });

  it("varian beda: beli A gratis B, dibatasi qty B di keranjang", () => {
    const p = makePromo({
      kind: "BUY_X_GET_Y",
      buyVariantId: "A",
      buyQty: 3,
      getVariantId: "B",
      getQty: 1,
      getDiscountPct: 50, // diskon 50% untuk B
    });
    // beli 6 A → 2 bundel → berhak 2 unit B diskon; keranjang punya 2 B @8rb → 2*8rb*50% = 8rb.
    expect(promoDiscount(p, 100_000, [line("A", 10_000, 6), line("B", 8_000, 2)])).toBe(8_000);
    // hanya 1 B di keranjang → dibatasi 1 unit → 4rb.
    expect(promoDiscount(p, 100_000, [line("A", 10_000, 6), line("B", 8_000, 1)])).toBe(4_000);
    // tak ada B → 0.
    expect(promoDiscount(p, 100_000, [line("A", 10_000, 6)])).toBe(0);
  });

  it("dipakai bestAutoPromo dengan baris keranjang", () => {
    const best = bestAutoPromo([b2g1], 30_000, MON_1430, [line("A", 10_000, 3)]);
    expect(best?.promo.id).toBe("p1");
    expect(best?.discount).toBe(10_000);
  });
});

describe("applyVoucher", () => {
  const voucher = makePromo({ id: "v", code: "HEMAT25", kind: "ORDER_PERCENT", value: 25, minSpend: 50_000 });

  it("kode valid → potongan", () => {
    const r = applyVoucher([voucher], "hemat25", 100_000, MON_1430);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.discount).toBe(25_000);
  });

  it("kode tidak ada → error", () => {
    const r = applyVoucher([voucher], "SALAH", 100_000, MON_1430);
    expect(r.ok).toBe(false);
  });

  it("minimal belanja belum terpenuhi → error", () => {
    const r = applyVoucher([voucher], "HEMAT25", 10_000, MON_1430);
    expect(r.ok).toBe(false);
  });
});
