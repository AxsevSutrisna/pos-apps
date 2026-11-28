import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getRepo } from "@/data/repo";
import type { PayMethod, SalesReport } from "@/domain/types";
import { formatRupiah } from "@/domain/format";

const RANGES = [
  { days: 1, label: "Hari ini" },
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
];

const METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

export function LaporanPage() {
  const [days, setDays] = useState(7);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);

  const { from, to } = useMemo(() => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [days]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getRepo()
      .then((r) => r.getSalesReport(from, to))
      .then((rep) => {
        if (alive) {
          setReport(rep);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [from, to]);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
            ← Beranda
          </Link>
          <h1 className="text-lg font-bold">Laporan</h1>
          <div className="ml-auto flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  days === r.days
                    ? "bg-white text-teal-700 shadow-sm dark:bg-slate-900 dark:text-teal-400"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-4 p-4">
        {loading || !report ? (
          <p className="py-16 text-center text-slate-400">Memuat laporan…</p>
        ) : report.salesCount === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
            <p className="text-slate-400">
              Belum ada transaksi pada rentang ini. Lakukan penjualan di layar Kasir.
            </p>
          </div>
        ) : (
          <>
            <StatTiles report={report} />
            <DailyChart daily={report.daily} />
            <div className="grid gap-4 lg:grid-cols-2">
              <TopProducts items={report.topProducts} />
              <PaymentBreakdown byMethod={report.byMethod} revenue={report.revenue} />
            </div>
            <RecentSales recent={report.recent} />
          </>
        )}
      </div>
    </main>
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
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            {t.label}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{t.value}</p>
        </div>
      ))}
    </div>
  );
}

// ---- Bar penjualan harian (satu seri → tanpa legenda; judul menamainya) ----

function DailyChart({ daily }: { daily: SalesReport["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.revenue));
  const CH = 168; // tinggi area plot (px)
  const labelEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : 5;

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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-base font-bold">Penjualan harian</h2>
        <span className="text-xs text-slate-400">tertinggi {formatRupiah(max)}</span>
      </div>
      {/* area plot: garis dasar recessive, bar menempel baseline */}
      <div
        className="flex items-end gap-[2px] border-b border-slate-200 dark:border-slate-800"
        style={{ height: CH }}
      >
        {daily.map((d) => {
          const h = d.revenue > 0 ? Math.max(4, (d.revenue / max) * CH) : 2;
          return (
            <div
              key={d.date}
              title={`${fmtFull(d.date)} · ${formatRupiah(d.revenue)} · ${d.count} transaksi`}
              className="group flex flex-1 items-end justify-center"
              style={{ height: CH }}
            >
              <div
                className={`w-full rounded-t-[4px] transition group-hover:opacity-80 ${
                  d.revenue > 0
                    ? "bg-teal-600 dark:bg-teal-500"
                    : "bg-slate-200 dark:bg-slate-700"
                }`}
                style={{ height: h }}
              />
            </div>
          );
        })}
      </div>
      {/* label sumbu-x (selektif) */}
      <div className="mt-1 flex gap-[2px]">
        {daily.map((d, i) => (
          <div
            key={d.date}
            className="flex-1 text-center text-[10px] tabular-nums text-slate-400"
          >
            {i % labelEvery === 0 || i === daily.length - 1 ? fmtDay(d.date) : ""}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-400">Arahkan kursor ke batang untuk nilai per hari.</p>
    </section>
  );
}

// ---- Produk terlaris (bar horizontal, satu hue) ----

function TopProducts({ items }: { items: SalesReport["topProducts"] }) {
  const maxQty = Math.max(1, ...items.map((i) => i.qty));
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-4 text-base font-bold">Produk terlaris</h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-400">Belum ada data.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((p) => (
            <li key={p.productId} title={`${p.qty} terjual · ${formatRupiah(p.revenue)}`}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">{p.name}</span>
                <span className="shrink-0 tabular-nums text-slate-500">
                  {p.qty} · {formatRupiah(p.revenue)}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-teal-600 dark:bg-teal-500"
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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-4 text-base font-bold">Metode pembayaran</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-slate-400">Belum ada data.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="pb-2 font-semibold">Metode</th>
              <th className="pb-2 text-right font-semibold">Transaksi</th>
              <th className="pb-2 text-right font-semibold">Jumlah</th>
              <th className="pb-2 text-right font-semibold">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {sorted.map((m) => (
              <tr key={m.method}>
                <td className="py-2 font-medium">{METHOD_LABEL[m.method]}</td>
                <td className="py-2 text-right tabular-nums text-slate-500">{m.count}</td>
                <td className="py-2 text-right tabular-nums">{formatRupiah(m.amount)}</td>
                <td className="py-2 text-right tabular-nums text-slate-500">
                  {Math.round((m.amount / total) * 100)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-xs text-slate-400">
        Total diterima: <b className="text-slate-600 dark:text-slate-300">{formatRupiah(revenue)}</b>
      </p>
    </section>
  );
}

// ---- Transaksi terbaru ----

function RecentSales({ recent }: { recent: SalesReport["recent"] }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-4 text-base font-bold">Transaksi terbaru</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="pb-2 font-semibold">Nomor</th>
              <th className="pb-2 font-semibold">Waktu</th>
              <th className="pb-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.map((s) => (
              <tr key={s.number}>
                <td className="py-2 font-mono text-xs">{s.number}</td>
                <td className="py-2 text-slate-500">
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
