import { describe, expect, it } from "vitest";
import { formatReceiptText, formatZReportText, type ReceiptData } from "./receipt";
import { DEFAULT_RECEIPT_CONFIG } from "./types";

const sampleReceipt = (over: Partial<ReceiptData> = {}): ReceiptData => ({
  store: { name: "Toko Maju", address: "Jl. Merdeka 1", phone: "08123456" },
  number: "INV-20261205-0001",
  at: new Date("2026-12-05T10:00:00Z"),
  cashier: "Budi",
  items: [{ name: "Kopi", qty: 2, price: 10_000, lineTotal: 20_000 }],
  subtotal: 20_000,
  discount: 0,
  tax: 0,
  total: 20_000,
  payments: [{ method: "CASH", amount: 20_000 }],
  paid: 20_000,
  change: 0,
  ...over,
});

describe("receipt / isCopy", () => {
  it("tidak menampilkan penanda salinan pada struk normal", () => {
    const text = formatReceiptText(sampleReceipt());
    expect(text).not.toContain("SALINAN STRUK");
  });

  it("menampilkan penanda SALINAN STRUK saat isCopy = true", () => {
    const text = formatReceiptText(sampleReceipt({ isCopy: true }));
    expect(text).toContain("*** SALINAN STRUK ***");
  });

  it("tetap menampilkan penanda salinan meski field info lain disembunyikan", () => {
    const cfg = {
      ...DEFAULT_RECEIPT_CONFIG,
      show: {
        ...DEFAULT_RECEIPT_CONFIG.show,
        number: false,
        dateTime: false,
        cashier: false,
      },
    };
    const text = formatReceiptText(sampleReceipt({ isCopy: true }), cfg);
    expect(text).toContain("*** SALINAN STRUK ***");
  });
});

describe("receipt / formatZReportText", () => {
  it("menyusun teks Laporan Z lengkap dengan rekonsiliasi laci & selisih", () => {
    const text = formatZReportText(
      {
        store: { name: "Toko Maju" },
        summary: {
          session: {
            id: "s1",
            openedAt: "2026-12-05T08:00:00Z",
            openedByName: "Kasir 1",
            openingFloat: 100_000,
            closedAt: "2026-12-05T16:00:00Z",
            closedByName: "Kasir 1",
            countedCash: 245_000,
            expectedCash: 250_000,
            status: "CLOSED",
            note: "Selisih uang kecil",
          },
          cashSales: 180_000,
          cashIn: 20_000,
          cashOut: 50_000,
          expectedCash: 250_000,
          variance: -5_000,
          salesCount: 12,
          byMethod: [
            { method: "CASH", amount: 180_000, count: 10 },
            { method: "QRIS", amount: 40_000, count: 2 },
          ],
          movements: [],
        },
      },
      32,
    );

    expect(text).toContain("LAPORAN Z / REKAP SHIFT");
    expect(text).toContain("Status: DITUTUP");
    expect(text).toContain("Transaksi");
    expect(text).toContain("Tunai (10x)");
    expect(text).toContain("250.000");
    expect(text).toContain("245.000");
    expect(text).toContain("-5.000");
    expect(text).toContain("Selisih uang kecil");
  });
});
