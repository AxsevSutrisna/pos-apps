import { useEffect, useMemo, useState, type ReactNode } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { useAsyncData } from "@/hooks/useAsyncData";
import { formatRupiah } from "@/domain/format";
import { ErrorState } from "@/components";
import type { SalesReport } from "@/domain/types";

const RANGES = [
  { days: 1, label: "Hari ini" },
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
];

export function Dashboard() {
  const { user } = useAuth();
  const [days, setDays] = useState(7);

  // Katalog (sekali muat) — untuk stok & barang tidak laku (agregat per produk).
  const { data: base } = useAsyncData(async () => {
    const r = await getRepo();
    const [catalog, store] = await Promise.all([r.listCatalog(), r.getStore()]);
    return { catalog, store };
  });
  const products = base?.catalog ?? [];

  // Laporan penjualan untuk rentang terpilih.
  const { from, to } = useMemo(() => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [days]);

  const [report, setReport] = useState<SalesReport | null>(null);
  const [purchases, setPurchases] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then(async (r) => {
        const [rep, pt] = await Promise.all([
          r.getSalesReport(from, to),
          r.purchasesTotal(from, to),
        ]);
        if (alive) {
          setReport(rep);
          setPurchases(pt);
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
  }, [from, to, tick]);

  const revenue = report?.revenue ?? 0;
  const profit = report?.estProfit ?? 0;
  const cogs = Math.max(0, revenue - profit);
  const salesCount = report?.salesCount ?? 0;
  const itemsSold = report?.itemsSold ?? 0;

  // Agregat stok & modal per produk (jumlah antar varian).
  const active = useMemo(
    () =>
      products
        .filter((p) => p.isActive)
        .map((p) => ({
          id: p.id,
          name: p.name,
          unit: p.unit,
          stock: p.variants.reduce((s, v) => s + v.stock, 0),
          capital: p.variants.reduce((s, v) => s + v.costPrice * Math.max(0, v.stock), 0),
        })),
    [products],
  );
  const habis = useMemo(() => active.filter((p) => p.stock <= 0), [active]);
  const menipis = useMemo(
    () => active.filter((p) => p.stock > 0 && p.stock <= 5).sort((a, b) => a.stock - b.stock),
    [active],
  );
  const deadStock = useMemo(() => {
    const sold = new Set((report?.productSales ?? []).map((s) => s.productId));
    return active
      .filter((p) => p.stock > 0 && !sold.has(p.id))
      .sort((a, b) => b.capital - a.capital);
  }, [active, report]);

  const top = report?.topProducts ?? [];
  const rangeLabel = days === 1 ? "hari ini" : `${days} hari terakhir`;

  return (
    <div className="h-full overflow-auto">
      <div className="px-6 py-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-brand-600 dark:text-brand-400">
              Ringkasan · {rangeLabel}
            </p>
            <h1 className="mt-1 text-2xl font-bold">{base?.store.name ?? "Dashboard"}</h1>
            {user && (
              <p className="mt-1 text-sm text-ink-muted">
                Masuk sebagai <b className="text-ink">{user.name}</b> · {user.roleName}
              </p>
            )}
          </div>
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  days === r.days
                    ? "bg-card text-ink shadow-card"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {loadError ? (
          <ErrorState
            message={loadError}
            onRetry={() => setTick((t) => t + 1)}
            className="mt-6 rounded-2xl border border-line bg-card shadow-card"
          />
        ) : (
          <>
        {/* Stat tiles */}
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            tone="brand"
            icon={<CoinIcon />}
            label="Pendapatan"
            value={formatRupiah(revenue)}
            sub={`${salesCount.toLocaleString("id-ID")} transaksi`}
            loading={loading}
          />
          <StatTile
            tone="slate"
            icon={<TrendIcon />}
            label="Laba kotor (est.)"
            value={formatRupiah(profit)}
            sub={revenue > 0 ? `${Math.round((profit / revenue) * 100)}% margin` : "–"}
            loading={loading}
          />
          <StatTile
            tone="amber"
            icon={<WalletIcon />}
            label="Modal terjual / HPP"
            value={formatRupiah(cogs)}
            sub="perkiraan pengeluaran"
            loading={loading}
          />
          <StatTile
            tone="slate"
            icon={<TagIcon />}
            label="Item terjual"
            value={itemsSold.toLocaleString("id-ID")}
            sub={`${active.length} produk aktif`}
            loading={loading}
          />
        </div>

        {/* Pengeluaran pembelian (barang masuk) — pengeluaran riil */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-4 py-3 shadow-card">
          <span className="text-sm text-ink-muted">
            Pengeluaran pembelian ({rangeLabel})
            <span className="ml-2 text-xs text-ink-faint">neto (pembelian − retur) · riil</span>
          </span>
          <b className="text-lg tabular-nums text-ink">{formatRupiah(purchases)}</b>
        </div>

        {/* Grafik penjualan harian */}
        <Card title="Penjualan harian" className="mt-4">
          {report ? <DailyBars daily={report.daily} /> : <Skeleton h={180} />}
        </Card>

        {/* Terlaris + Stok perlu perhatian */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Barang paling laku" desc={`Berdasarkan ${rangeLabel}`}>
            {!report ? (
              <Skeleton h={160} />
            ) : top.length === 0 ? (
              <Empty>Belum ada penjualan pada rentang ini.</Empty>
            ) : (
              <RankBars items={top} />
            )}
          </Card>

          <Card
            title="Stok perlu perhatian"
            desc={`${habis.length} habis · ${menipis.length} menipis`}
          >
            {habis.length === 0 && menipis.length === 0 ? (
              <Empty>Semua stok aman.</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {habis.map((p) => (
                  <StockRow key={p.id} name={p.name} stock={p.stock} unit={p.unit} tone="red" />
                ))}
                {menipis.map((p) => (
                  <StockRow key={p.id} name={p.name} stock={p.stock} unit={p.unit} tone="amber" />
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Barang tidak laku + Transaksi terbaru */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Barang tidak laku" desc={`Belum terjual dalam ${rangeLabel}`}>
            {!report ? (
              <Skeleton h={160} />
            ) : deadStock.length === 0 ? (
              <Empty>Semua produk bergerak.</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {deadStock.slice(0, 6).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                    <span className="min-w-0 truncate font-medium">{p.name}</span>
                    <span className="shrink-0 tabular-nums text-ink-muted">
                      {p.stock} {p.unit} · {formatRupiah(p.capital)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Transaksi terbaru">
            {!report ? (
              <Skeleton h={160} />
            ) : report.recent.length === 0 ? (
              <Empty>Belum ada transaksi.</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {report.recent.map((s) => (
                  <li key={s.number} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                    <span className="font-mono text-xs text-ink-muted">{s.number}</span>
                    <span className="tabular-nums text-ink-faint">
                      {new Date(s.at).toLocaleString("id-ID", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="ml-auto font-semibold tabular-nums">{formatRupiah(s.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---- Komponen UI ----

function Card({
  title,
  desc,
  className,
  children,
}: {
  title: string;
  desc?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-line bg-card p-5 shadow-card ${className ?? ""}`}>
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h2 className="text-base font-bold">{title}</h2>
        {desc && <span className="truncate text-xs text-ink-faint">{desc}</span>}
      </div>
      {children}
    </section>
  );
}

const TONES = {
  brand: "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  slate: "bg-subtle text-ink-muted",
};

function StatTile({
  tone,
  icon,
  label,
  value,
  sub,
  loading,
}: {
  tone: keyof typeof TONES;
  icon: ReactNode;
  label: string;
  value: string;
  sub: string;
  loading: boolean;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="flex items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${TONES[tone]}`}>
          {icon}
        </span>
        <span className="text-xs font-medium text-ink-faint">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-bold tabular-nums">
        {loading ? <span className="text-ink-faint">…</span> : value}
      </p>
      <p className="mt-0.5 text-xs text-ink-muted">{sub}</p>
    </div>
  );
}

function DailyBars({ daily }: { daily: SalesReport["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.revenue));
  const CH = 160;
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
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <span className="text-xs text-ink-faint">Pendapatan per hari</span>
        <span className="text-xs text-ink-faint">tertinggi {formatRupiah(max)}</span>
      </div>
      <div className="flex items-end gap-[3px] border-b border-line" style={{ height: CH }}>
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
                tabIndex={0}
                aria-label={`${fmtFull(d.date)}: ${formatRupiah(d.revenue)}, ${d.count} transaksi`}
                className={`group relative w-full rounded-t outline-none transition hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-500/50 ${
                  d.revenue > 0 ? "bg-brand-600 dark:bg-brand-500" : "bg-subtle"
                }`}
                style={{ height: h }}
              >
                {/* Popup nominal saat hover / fokus keyboard */}
                <div
                  className={`pointer-events-none absolute bottom-full z-20 mb-2 w-max rounded-lg border border-line bg-card px-3 py-2 text-left opacity-0 shadow-pop transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 ${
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
      <div className="mt-1 flex gap-[3px]">
        {daily.map((d, i) => (
          <div key={d.date} className="flex-1 text-center text-[10px] tabular-nums text-ink-faint">
            {i % labelEvery === 0 || i === daily.length - 1 ? fmtDay(d.date) : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

function RankBars({ items }: { items: SalesReport["topProducts"] }) {
  const maxQty = Math.max(1, ...items.map((i) => i.qty));
  return (
    <ul className="space-y-3">
      {items.map((p, idx) => (
        <li key={p.productId} title={`${p.qty} terjual · ${formatRupiah(p.revenue)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-medium">
              <span className="mr-1.5 text-ink-faint">{idx + 1}.</span>
              {p.name}
            </span>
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
  );
}

function StockRow({
  name,
  stock,
  unit,
  tone,
}: {
  name: string;
  stock: number;
  unit: string;
  tone: "red" | "amber";
}) {
  const badge =
    tone === "red"
      ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300";
  return (
    <li className="flex items-center justify-between gap-2 py-2.5 text-sm">
      <span className="min-w-0 truncate font-medium">{name}</span>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${badge}`}>
        {stock <= 0 ? "Habis" : `${stock} ${unit}`}
      </span>
    </li>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-ink-faint">{children}</p>;
}

function Skeleton({ h }: { h: number }) {
  return (
    <div className="animate-pulse rounded-xl bg-subtle" style={{ height: h }} aria-hidden="true" />
  );
}

// ---- Ikon stat ----

function IconBase({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}
function CoinIcon() {
  return (
    <IconBase>
      <circle cx="12" cy="12" r="8" />
      <path d="M9.5 9.5a2.5 2 0 0 1 5 0c0 1.4-2.5 1.6-2.5 3M12 16h.01" />
    </IconBase>
  );
}
function TrendIcon() {
  return (
    <IconBase>
      <path d="M3 17l6-6 4 4 7-7" />
      <path d="M14 7h6v6" />
    </IconBase>
  );
}
function WalletIcon() {
  return (
    <IconBase>
      <path d="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1" />
      <path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6H6a2 2 0 0 1-2-2Z" />
      <path d="M16 13h.01" />
    </IconBase>
  );
}
function TagIcon() {
  return (
    <IconBase>
      <path d="M20.59 13.41 13.42 20.6a2 2 0 0 1-2.83 0L3 13V3h10l7.59 7.59a2 2 0 0 1 0 2.82Z" />
      <path d="M7 7h.01" />
    </IconBase>
  );
}
