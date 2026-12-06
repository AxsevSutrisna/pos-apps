import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { formatRupiah } from "@/domain/format";
import { downloadText, toCSV } from "@/domain/csv";
import { Pagination, ErrorState } from "@/components";

const WINDOWS = [30, 60, 90];

function lastSoldLabel(days: number | null): string {
  if (days == null) return "Belum pernah";
  if (days <= 0) return "Hari ini";
  return `${days} hari lalu`;
}

export function DeadStockPage() {
  const [days, setDays] = useState(60);
  const { data, loading, reload, error: loadError } = useAsyncData(() =>
    getRepo().then((r) => r.listDeadStock({ days })),
  );
  const rows = data ?? [];
  const [query, setQuery] = useState("");

  function changeDays(d: number) {
    setDays(d);
    reload();
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.productName.toLowerCase().includes(q) ||
        (r.variantName?.toLowerCase().includes(q) ?? false) ||
        (r.sku?.toLowerCase().includes(q) ?? false) ||
        (r.categoryName?.toLowerCase().includes(q) ?? false),
    );
  }, [rows, query]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, query, 25);

  const tiedCapital = useMemo(() => filtered.reduce((s, r) => s + r.stockValue, 0), [filtered]);
  const neverSold = useMemo(() => rows.filter((r) => r.daysSinceSold == null).length, [rows]);

  function label(r: { productName: string; variantName: string | null }) {
    return r.variantName ? `${r.productName} – ${r.variantName}` : r.productName;
  }

  function exportCsv() {
    const header = ["produk", "kategori", "sku", "satuan", "stok", "nilai_modal", "terakhir_terjual_hari"];
    const out: (string | number)[][] = [header];
    for (const r of filtered) {
      out.push([
        label(r),
        r.categoryName ?? "",
        r.sku ?? "",
        r.unit,
        r.stock,
        r.stockValue,
        r.daysSinceSold ?? "belum pernah",
      ]);
    }
    downloadText(`stok-mati-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(out));
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Stok Mati</h1>
        <p className="text-sm text-ink-muted">
          Barang berstok yang tidak terjual dalam periode tertentu (modal tertahan)
        </p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Tile label="Barang tidak laku" value={rows.length.toString()} tone="amber" />
          <Tile label="Belum pernah terjual" value={neverSold.toString()} tone="red" />
          <Tile label="Modal tertahan" value={formatRupiah(tiedCapital)} />
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-subtle p-1">
            {WINDOWS.map((d) => (
              <button
                key={d}
                onClick={() => changeDays(d)}
                className={[
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                  days === d ? "bg-card text-ink shadow-card" : "text-ink-muted hover:text-ink",
                ].join(" ")}
              >
                {d} hari
              </button>
            ))}
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari produk / SKU / kategori…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <button
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600 disabled:opacity-50"
          >
            Ekspor
          </button>
        </div>

        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 text-right font-semibold">Stok</th>
                <th className="px-4 py-3 text-right font-semibold">Nilai modal</th>
                <th className="px-4 py-3 text-right font-semibold">Terakhir terjual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={5} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada stok mati pada periode ini. Perputaran barang sehat.
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => (
                  <tr key={r.variantId}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{label(r)}</p>
                      {r.sku && <p className="text-xs text-ink-faint tabular-nums">{r.sku}</p>}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{r.categoryName ?? "–"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {r.stock} <span className="text-xs text-ink-faint">{r.unit}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatRupiah(r.stockValue)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`tabular-nums ${
                          r.daysSinceSold == null
                            ? "font-semibold text-red-600 dark:text-red-400"
                            : "text-ink-muted"
                        }`}
                      >
                        {lastSoldLabel(r.daysSinceSold)}
                      </span>
                    </td>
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
          unit="barang"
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
