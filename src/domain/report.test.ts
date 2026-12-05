import { describe, expect, it } from "vitest";
import { toCSV } from "./csv";
import { buildSalesReport, buildSalesReportCsvRows } from "./report";

describe("report / buildSalesReportCsvRows", () => {
  it("menyusun ringkasan, metode bayar, harian, dan produk ke format CSV", () => {
    const report = buildSalesReport(
      "2026-12-01T00:00:00.000Z",
      "2026-12-02T23:59:59.999Z",
      [{ number: "INV-1", at: "2026-12-01T10:00:00.000Z", total: 50_000 }],
      [
        {
          productId: "p1",
          name: "Kopi",
          qty: 2,
          price: 25_000,
          cost: 15_000,
          unitFactor: 1,
          lineTotal: 50_000,
        },
      ],
      [{ method: "QRIS", amount: 50_000 }],
    );

    const rows = buildSalesReportCsvRows(report, 5_000, "2026-12-01", "2026-12-02");
    const csv = toCSV(rows);

    expect(csv).toContain("RINGKASAN PERIODE,2026-12-01 s.d. 2026-12-02");
    expect(csv).toContain("Omzet (Rp),50000");
    expect(csv).toContain("Estimasi Laba Kotor (Rp),20000");
    expect(csv).toContain("Pengeluaran (Rp),5000");
    expect(csv).toContain("Estimasi Laba Bersih (Rp),15000");
    expect(csv).toContain("QRIS,1,50000");
    expect(csv).toContain("Kopi,2,50000");
  });
});
