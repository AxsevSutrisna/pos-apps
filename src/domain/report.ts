import type { PayMethod, SalesReport } from "./types";

// Agregasi laporan penjualan — FUNGSI MURNI (tanpa DB). Dipakai oleh semua
// implementasi repo supaya logika rekap tidak diduplikasi. Repo cukup mengambil
// baris mentah (sales/items/payments) lalu memanggil buildSalesReport.

export interface ReportSale {
  number: string;
  at: string;
  total: number;
}
export interface ReportItem {
  productId: string;
  name: string;
  qty: number; // dalam satuan terjual
  price: number; // harga per satuan terjual
  cost: number; // HPP per satuan terjual (snapshot)
  unitFactor: number; // satuan dasar per 1 satuan terjual → qty basis = qty × unitFactor
  lineTotal: number;
}
export interface ReportPayment {
  method: PayMethod;
  amount: number;
}

function dateKey(d: Date): string {
  return (
    `${d.getFullYear()}-` +
    `${String(d.getMonth() + 1).padStart(2, "0")}-` +
    `${String(d.getDate()).padStart(2, "0")}`
  );
}

export function buildSalesReport(
  fromISO: string,
  toISO: string,
  sales: ReportSale[],
  items: ReportItem[],
  payments: ReportPayment[],
): SalesReport {
  const revenue = sales.reduce((x, s) => x + s.total, 0);
  // Item terjual dihitung dalam SATUAN DASAR (qty × unitFactor) agar satuan
  // campuran (pcs + karton) dapat dijumlahkan secara bermakna.
  const itemsSold = items.reduce((x, i) => x + i.qty * i.unitFactor, 0);
  // Laba pakai HPP yang di-snapshot per baris (i.cost, per satuan terjual) →
  // histori tak bergeser saat harga beli produk diubah kemudian.
  const estProfit = items.reduce((x, i) => x + (i.price - i.cost) * i.qty, 0);

  // Per metode pembayaran
  const methodMap = new Map<PayMethod, { amount: number; count: number }>();
  for (const p of payments) {
    const m = methodMap.get(p.method) ?? { amount: 0, count: 0 };
    m.amount += p.amount;
    m.count += 1;
    methodMap.set(p.method, m);
  }
  const byMethod = [...methodMap.entries()].map(([method, v]) => ({
    method,
    amount: v.amount,
    count: v.count,
  }));

  // Produk terlaris
  const prodMap = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const i of items) {
    const e = prodMap.get(i.productId) ?? { name: i.name, qty: 0, revenue: 0 };
    e.qty += i.qty * i.unitFactor; // satuan dasar
    e.revenue += i.lineTotal;
    prodMap.set(i.productId, e);
  }
  const productSales = [...prodMap.entries()]
    .map(([productId, v]) => ({
      productId,
      name: v.name,
      qty: v.qty,
      revenue: v.revenue,
    }))
    .sort((a, b) => b.qty - a.qty);
  const topProducts = productSales.slice(0, 5);

  // Penjualan harian (isi semua hari dalam rentang, termasuk yang nol)
  const dayAgg = new Map<string, { revenue: number; count: number }>();
  for (const s of sales) {
    const k = dateKey(new Date(s.at));
    const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
    e.revenue += s.total;
    e.count += 1;
    dayAgg.set(k, e);
  }
  const daily: SalesReport["daily"] = [];
  const cursor = new Date(fromISO);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(toISO);
  while (cursor.getTime() <= end.getTime()) {
    const k = dateKey(cursor);
    const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
    daily.push({ date: k, revenue: e.revenue, count: e.count });
    cursor.setDate(cursor.getDate() + 1);
  }

  const recent = [...sales]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 8)
    .map((s) => ({ number: s.number, at: s.at, total: s.total }));

  return {
    from: fromISO,
    to: toISO,
    salesCount: sales.length,
    revenue,
    itemsSold,
    estProfit,
    byMethod,
    topProducts,
    productSales,
    daily,
    recent,
  };
}

const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

/** Susun baris CSV laporan penjualan (ringkasan, metode bayar, harian, produk). FUNGSI MURNI. */
export function buildSalesReportCsvRows(
  report: SalesReport,
  expenses: number,
  fromDate: string,
  toDate: string,
): (string | number)[][] {
  const netProfit = report.estProfit - expenses;
  const rows: (string | number)[][] = [
    ["RINGKASAN PERIODE", `${fromDate} s.d. ${toDate}`],
    ["Jumlah Transaksi", report.salesCount],
    ["Omzet (Rp)", report.revenue],
    ["Item Terjual (Satuan Dasar)", report.itemsSold],
    ["Estimasi Laba Kotor (Rp)", report.estProfit],
    ["Pengeluaran (Rp)", expenses],
    ["Estimasi Laba Bersih (Rp)", netProfit],
    [],
    ["METODE PEMBAYARAN", "Transaksi", "Nominal (Rp)"],
    ...report.byMethod
      .slice()
      .sort((a, b) => b.amount - a.amount)
      .map((m) => [PAY_METHOD_LABEL[m.method] ?? m.method, m.count, m.amount]),
    [],
    ["PENJUALAN HARIAN", "Transaksi", "Omzet (Rp)"],
    ...report.daily.map((d) => [d.date, d.count, d.revenue]),
    [],
    ["PENJUALAN PER PRODUK", "Qty Terjual (Dasar)", "Omzet (Rp)"],
    ...report.productSales.map((p) => [p.name, p.qty, p.revenue]),
  ];
  return rows;
}
