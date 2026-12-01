import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { formatRupiah } from "@/domain/format";
import type { StockMovementType } from "@/domain/types";
import { Pagination, ErrorState } from "@/components";

const TYPE_LABEL: Record<StockMovementType, string> = {
  SALE: "Penjualan",
  PURCHASE: "Pembelian",
  ADJUSTMENT: "Penyesuaian",
  RETURN: "Retur",
  OPNAME: "Opname / Awal",
  TRANSFER: "Transfer",
};

const TYPE_TONE: Record<StockMovementType, string> = {
  SALE: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  PURCHASE: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  ADJUSTMENT: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  RETURN: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  OPNAME: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  TRANSFER: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
};

const TYPES = Object.keys(TYPE_LABEL) as StockMovementType[];

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StokPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const r = await getRepo();
    const [catalog, ledger] = await Promise.all([r.listCatalog(), r.listStockLedger(300)]);
    return { catalog, ledger };
  });
  const catalog = data?.catalog ?? [];
  const ledger = data?.ledger ?? [];

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | StockMovementType>("all");

  // Ringkasan stok dari katalog (agregat varian).
  const summary = useMemo(() => {
    let variantCount = 0;
    let capital = 0;
    let low = 0;
    let out = 0;
    for (const p of catalog) {
      for (const v of p.variants) {
        if (!v.isActive) continue;
        variantCount += 1;
        capital += v.costPrice * Math.max(0, v.stock);
        if (v.stock <= 0) out += 1;
        else if (v.stock <= v.minStock) low += 1;
      }
    }
    return { variantCount, capital, low, out };
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ledger.filter((m) => {
      if (typeFilter !== "all" && m.type !== typeFilter) return false;
      if (!q) return true;
      return (
        m.productName.toLowerCase().includes(q) ||
        m.variantName.toLowerCase().includes(q) ||
        (m.ref?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [ledger, query, typeFilter]);

  const { pageRows: rows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, `${query}|${typeFilter}`, 25);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Stok &amp; Mutasi</h1>
        <p className="text-sm text-ink-muted">Saldo stok &amp; riwayat pergerakan barang</p>
      </header>

      <div className="px-6 py-5">
        {/* Ringkasan */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Varian aktif" value={summary.variantCount.toString()} />
          <Tile label="Nilai stok (modal)" value={formatRupiah(summary.capital)} />
          <Tile label="Stok menipis" value={summary.low.toString()} tone="amber" />
          <Tile label="Stok habis" value={summary.out.toString()} tone="red" />
        </div>

        {/* Filter */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari produk / varian / ref…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            aria-label="Filter jenis mutasi"
            className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="all">Semua jenis</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>

        {/* Ledger */}
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
                <th className="px-4 py-3 font-semibold">Jenis</th>
                <th className="px-4 py-3 text-right font-semibold">Mutasi</th>
                <th className="px-4 py-3 font-semibold">Gudang</th>
                <th className="px-4 py-3 font-semibold">Ref</th>
                <th className="px-4 py-3 font-semibold">Oleh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={7} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-ink-faint">
                    {ledger.length === 0
                      ? "Belum ada pergerakan stok."
                      : "Tidak ada mutasi cocok dengan filter."}
                  </td>
                </tr>
              ) : (
                rows.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                      {fmtAt(m.at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{m.productName}</p>
                      {m.variantName && m.variantName !== "Default" && m.variantName !== "–" && (
                        <p className="text-xs text-ink-faint">{m.variantName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${TYPE_TONE[m.type]}`}
                      >
                        {TYPE_LABEL[m.type]}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        m.qty < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {m.qty > 0 ? "+" : ""}
                      {m.qty} {m.unitName}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{m.warehouseName ?? "–"}</td>
                    <td className="px-4 py-3 text-ink-muted">{m.ref ?? "–"}</td>
                    <td className="px-4 py-3 text-ink-muted">{m.userName ?? "–"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          unit="mutasi"
        />
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "amber" | "red";
}) {
  const valTone =
    tone === "amber"
      ? "text-amber-600 dark:text-amber-400"
      : tone === "red"
        ? "text-red-600 dark:text-red-400"
        : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-card p-4 shadow-card">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${valTone}`}>{value}</p>
    </div>
  );
}
