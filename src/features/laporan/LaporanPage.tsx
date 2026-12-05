import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import type { PayMethod, SalesReport } from "@/domain/types";
import { formatRupiah } from "@/domain/format";
import { downloadText, toCSV } from "@/domain/csv";
import { buildSalesReportCsvRows } from "@/domain/report";
import { ErrorState } from "@/components";

type RangeKey = 1 | 7 | 30 | "custom";

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 1, label: "Hari ini" },
  { key: 7, label: "7 hari" },
  { key: 30, label: "30 hari" },
  { key: "custom", label: "Kustom" },
];

const METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function LaporanPage() {
  const [rangeKey, setRangeKey] = useState<RangeKey>(7);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toDateInput(d);
  });
  const [toDate, setToDate] = useState(() => toDateInput(new Date()));
  const [report, setReport] = useState<SalesReport | null>(null);
  const [expenses, setExpenses] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const dateInvalid = rangeKey === "custom" && (!fromDate || !toDate || fromDate > toDate);

  const { from, to, fromStr, toStr } = useMemo(() => {
    if (rangeKey === "custom" && fromDate && toDate && fromDate <= toDate) {
      const start = new Date(`${fromDate}T00:00:00`);
      const end = new Date(`${toDate}T23:59:59.999`);
      return {
        from: start.toISOString(),
        to: end.toISOString(),
        fromStr: fromDate,
        toStr: toDate,
      };
    }
    const days = typeof rangeKey === "number" ? rangeKey : 7;
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    start.setHours(0, 0, 0, 0);
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      fromStr: toDateInput(start),
      toStr: toDateInput(end),
    };
  }, [rangeKey, fromDate, toDate]);

  useEffect(() => {
    if (dateInvalid) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then(async (r) => {
        const [rep, exp] = await Promise.all([
          r.getSalesReport(from, to),
          r.expensesTotal(from, to),
        ]);
        if (alive) {
          setReport(rep);
          setExpenses(exp);
        }
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat data");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [from, to, tick, dateInvalid]);

  async function handleExportCsv() {
    if (!report || report.salesCount === 0 || dateInvalid) return;
    setExporting(true);
    setExportErr(null);
    try {
      const rows = buildSalesReportCsvRows(report, expenses, fromStr, toStr);
      await downloadText(`laporan-${fromStr}_${toStr}.csv`, toCSV(rows));
    } catch (e) {
      setExportErr(e instanceof Error ? e.message : "Gagal mengekspor CSV");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Laporan</h1>
        <p className="text-sm text-ink-muted">Penjualan, laba &amp; produk terlaris</p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            Rentang:{" "}
            {rangeKey === "custom"
              ? `${fromDate} s.d. ${toDate}`
              : RANGES.find((r) => r.key === rangeKey)?.label}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-lg bg-subtle p-1">
              {RANGES.map((r) => (
                <button
                  key={String(r.key)}
                  onClick={() => setRangeKey(r.key)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    rangeKey === r.key
                      ? "bg-card text-brand-600 shadow-card dark:text-brand-400"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting || loading || dateInvalid || !report || report.salesCount === 0}
              className="rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink transition hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
            >
              {exporting ? "Mengekspor…" : "Ekspor CSV"}
            </button>
          </div>
        </div>
        {rangeKey === "custom" && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card px-4 py-3">
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              <span>Dari</span>
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="Tanggal awal"
                className="rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-sm text-ink outline-none focus:border-brand-500 focus:bg-card"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              <span>Sampai</span>
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="Tanggal akhir"
                className="rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-sm text-ink outline-none focus:border-brand-500 focus:bg-card"
              />
            </label>
          </div>
        )}
        {exportErr && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
            {exportErr}
          </p>
        )}
        {dateInvalid ? (
          <div role="alert" className="rounded-2xl border border-dashed border-red-300 bg-red-50/60 p-8 text-center text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            Tanggal awal tidak boleh lebih besar dari tanggal akhir.
          </div>
        ) : loadError ? (
          <ErrorState
            message={loadError}
            onRetry={() => setTick((t) => t + 1)}
            className="rounded-2xl border border-dashed border-line bg-card"
          />
        ) : loading || !report ? (
          <p className="py-16 text-center text-ink-faint">Memuat laporan…</p>
        ) : report.salesCount === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-card p-12 text-center">
            <p className="text-ink-faint">
              Belum ada transaksi pada rentang ini. Lakukan penjualan di layar Kasir.
            </p>
          </div>
        ) : (
          <>
            <StatTiles report={report} />
            <NetProfitCard gross={report.estProfit} expenses={expenses} />
            <DailyChart daily={report.daily} />
            <div className="grid gap-4 lg:grid-cols-2">
              <TopProducts items={report.topProducts} />
              <PaymentBreakdown byMethod={report.byMethod} revenue={report.revenue} />
            </div>
            <RecentSales recent={report.recent} />
          </>
        )}
      </div>
    </div>
  );
}

// ---- Stat tiles (angka utama, tanpa warna seri) ----

function StatTiles({ report }: { report: SalesReport }) {
  const tiles = [
    { label: "Penjualan", value: formatRupiah(report.revenue) },
    { label: "Transaksi", value: String(report.salesCount) },
    { label: "Item terjual", value: String(report.itemsSold) },
    { label: "Estimasi laba", value: formatRupiah(report.estProfit) },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="rounded-2xl border border-line bg-card p-4 shadow-card"
        >
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t.label}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{t.value}</p>
        </div>
      ))}
    </div>
  );
}

// ---- Laba bersih = laba kotor - pengeluaran ----

function NetProfitCard({ gross, expenses }: { gross: number; expenses: number }) {
  const net = gross - expenses;
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="mb-3 text-base font-bold">Laba bersih</h2>
      <div className="space-y-1.5 tabular-nums">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-muted">Estimasi laba kotor</span>
          <span className="font-semibold">{formatRupiah(gross)}</span>
        </div>
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-muted">Pengeluaran</span>
          <span className="font-semibold text-red-600 dark:text-red-400">
            -{formatRupiah(expenses)}
          </span>
        </div>
        <div className="flex items-baseline justify-between border-t border-line pt-2">
          <span className="font-semibold">Laba bersih</span>
          <span
            className={`text-xl font-bold ${
              net >= 0 ? "text-brand-600 dark:text-brand-400" : "text-red-600 dark:text-red-400"
            }`}
          >
            {formatRupiah(net)}
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        Laba kotor dari margin penjualan (sudah dikurangi retur). Pengeluaran dari modul Pengeluaran.
      </p>
    </section>
  );
}

// ---- Bar penjualan harian (satu seri → tanpa legenda; judul menamainya) ----

function DailyChart({ daily }: { daily: SalesReport["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.revenue));
  const CH = 168; // tinggi area plot (px)
  const labelEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : Math.ceil(daily.length / 8);

  const fmtDay = (key: string) => {
    const d = new Date(key + "T00:00:00");
    return `${d.getDate()}/${d.getMonth() + 1}`;
  };
  const fmtFull = (key: string) =>
    new Date(key + "T00:00:00").toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "short",
    });

  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-base font-bold">Penjualan harian</h2>
        <span className="text-xs text-ink-faint">tertinggi {formatRupiah(max)}</span>
      </div>
      {/* area plot: garis dasar recessive, bar menempel baseline */}
      <div
        className="flex items-end gap-[2px] border-b border-line"
        style={{ height: CH }}
      >
        {daily.map((d, i) => {
          const h = d.revenue > 0 ? Math.max(4, (d.revenue / max) * CH) : 2;
          const first = i === 0;
          const last = i === daily.length - 1;
          return (
            <div
              key={d.date}
              className="flex flex-1 items-end justify-center"
              style={{ height: CH }}
            >
              <div
                className={`group relative w-full rounded-t-[4px] transition hover:opacity-90 ${
                  d.revenue > 0 ? "bg-brand-600 dark:bg-brand-500" : "bg-subtle"
                }`}
                style={{ height: h }}
              >
                <div
                  className={`pointer-events-none absolute bottom-full z-20 mb-2 w-max rounded-lg border border-line bg-card px-3 py-2 text-left opacity-0 shadow-pop transition-opacity duration-150 group-hover:opacity-100 ${
                    first ? "left-0" : last ? "right-0" : "left-1/2 -translate-x-1/2"
                  }`}
                >
                  <p className="text-xs font-semibold">{fmtFull(d.date)}</p>
                  <p className="text-sm font-bold tabular-nums text-brand-700 dark:text-brand-400">
                    {formatRupiah(d.revenue)}
                  </p>
                  <p className="text-xs text-ink-faint">{d.count} transaksi</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {/* label sumbu-x (selektif) */}
      <div className="mt-1 flex gap-[2px]">
        {daily.map((d, i) => (
          <div
            key={d.date}
            className="flex-1 text-center text-[10px] tabular-nums text-ink-faint"
          >
            {i % labelEvery === 0 || i === daily.length - 1 ? fmtDay(d.date) : ""}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---- Produk terlaris (bar horizontal, satu hue) ----

function TopProducts({ items }: { items: SalesReport["topProducts"] }) {
  const maxQty = Math.max(1, ...items.map((i) => i.qty));
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="mb-4 text-base font-bold">Produk terlaris</h2>
      {items.length === 0 ? (
        <p className="text-sm text-ink-faint">Belum ada data.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((p) => (
            <li key={p.productId} title={`${p.qty} terjual · ${formatRupiah(p.revenue)}`}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">{p.name}</span>
                <span className="shrink-0 tabular-nums text-ink-muted">
                  {p.qty} · {formatRupiah(p.revenue)}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-brand-600 dark:bg-brand-500"
                  style={{ width: `${(p.qty / maxQty) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---- Metode pembayaran (tabel; identitas lewat teks, bukan warna) ----

function PaymentBreakdown({
  byMethod,
  revenue,
}: {
  byMethod: SalesReport["byMethod"];
  revenue: number;
}) {
  const total = Math.max(1, byMethod.reduce((s, m) => s + m.amount, 0));
  const sorted = [...byMethod].sort((a, b) => b.amount - a.amount);
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="mb-4 text-base font-bold">Metode pembayaran</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-ink-faint">Belum ada data.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-faint">
              <th className="pb-2 font-semibold">Metode</th>
              <th className="pb-2 text-right font-semibold">Transaksi</th>
              <th className="pb-2 text-right font-semibold">Jumlah</th>
              <th className="pb-2 text-right font-semibold">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((m) => (
              <tr key={m.method}>
                <td className="py-2 font-medium">{METHOD_LABEL[m.method]}</td>
                <td className="py-2 text-right tabular-nums text-ink-muted">{m.count}</td>
                <td className="py-2 text-right tabular-nums">{formatRupiah(m.amount)}</td>
                <td className="py-2 text-right tabular-nums text-ink-muted">
                  {Math.round((m.amount / total) * 100)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-xs text-ink-faint">
        Total diterima: <b className="text-ink">{formatRupiah(revenue)}</b>
      </p>
    </section>
  );
}

// ---- Transaksi terbaru ----

function RecentSales({ recent }: { recent: SalesReport["recent"] }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="mb-4 text-base font-bold">Transaksi terbaru</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-faint">
              <th className="pb-2 font-semibold">Nomor</th>
              <th className="pb-2 font-semibold">Waktu</th>
              <th className="pb-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {recent.map((s) => (
              <tr key={s.number}>
                <td className="py-2 font-mono text-xs">{s.number}</td>
                <td className="py-2 text-ink-muted">
                  {new Date(s.at).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </td>
                <td className="py-2 text-right tabular-nums">{formatRupiah(s.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
