import { describe, it, expect } from "vitest";
import { calcTotals, changeFor, lineTotal, type CartLine } from "./cart";

const line = (over: Partial<CartLine> = {}): CartLine => ({
  productId: "p1",
  variantId: "v1",
  name: "Produk",
  price: 10_000,
  qty: 2,
  unitName: "pcs",
  unitFactor: 1,
  ...over,
});

describe("cart / lineTotal", () => {
  it("menghitung harga x qty", () => {
    expect(lineTotal(line())).toBe(20_000);
  });

  it("membatasi diskon baris agar tak melebihi bruto", () => {
    expect(lineTotal(line({ discount: 25_000 }))).toBe(0);
  });

  it("mengurangi diskon baris", () => {
    expect(lineTotal(line({ discount: 5_000 }))).toBe(15_000);
  });
});

describe("cart / calcTotals", () => {
  it("menjumlah subtotal, diskon baris, dan pajak per baris", () => {
    const totals = calcTotals([
      line({ price: 10_000, qty: 2, taxRate: 0.11 }),
      line({ price: 5_000, qty: 1, discount: 1_000 }),
    ]);
    expect(totals.subtotal).toBe(25_000);
    expect(totals.discount).toBe(1_000);
    // pajak hanya baris pertama: round(20.000 * 0.11) = 2.200
    expect(totals.tax).toBe(2_200);
    expect(totals.total).toBe(25_000 - 1_000 + 2_200);
  });

  it("menambahkan diskon nota di atas diskon baris", () => {
    const totals = calcTotals([line()], 3_000);
    expect(totals.discount).toBe(3_000);
    expect(totals.total).toBe(17_000);
  });

  it("mengabaikan diskon nota negatif", () => {
    const totals = calcTotals([line()], -5_000);
    expect(totals.discount).toBe(0);
    expect(totals.total).toBe(20_000);
  });

  it("total tidak pernah negatif", () => {
    const totals = calcTotals([line({ price: 1_000, qty: 1 })], 10_000);
    expect(totals.total).toBe(0);
  });
});

describe("cart / changeFor", () => {
  it("menghitung kembalian", () => {
    expect(changeFor(20_000, 50_000)).toBe(30_000);
  });

  it("tidak pernah negatif saat kurang bayar", () => {
    expect(changeFor(20_000, 15_000)).toBe(0);
  });
});
