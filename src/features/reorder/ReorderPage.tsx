import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { formatRupiah } from "@/domain/format";
import { downloadText, toCSV } from "@/domain/csv";
import { Pagination, ErrorState } from "@/components";

type Row = {
  variantId: string;
  label: string;
  categoryName: string | null;
  unit: string;
  sku: string | null;
  stock: number;
  minStock: number;
  costPrice: number;
  suggest: number; // saran jumlah pesan (isi ulang sampai 2× minimum)
};

export function ReorderPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(() =>
    getRepo().then((r) => r.listCatalog()),
  );
  const catalog = data ?? [];
  const [query, setQuery] = useState("");

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const p of catalog) {
      if (!p.isActive) continue;
      for (const v of p.variants) {
        if (!v.isActive) continue;
        if (v.stock > v.minStock) continue; // hanya menipis / habis
        const label =
          v.variantName && v.variantName !== "Default"
            ? `${v.productName} – ${v.variantName}`
            : v.productName;
        out.push({
          variantId: v.id,
          label,
          categoryName: v.categoryName,
          unit: p.unit,
          sku: v.sku,
          stock: v.stock,
          minStock: v.minStock,
          costPrice: v.costPrice,
          suggest: Math.max(v.minStock, v.minStock * 2 - v.stock),
        });
      }
    }
    // Urut paling genting: stok terendah dulu, lalu paling jauh di bawah minimum.
    return out.sort(
      (a, b) => a.stock - b.stock || a.stock - a.minStock - (b.stock - b.minStock),
    );
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        (r.sku?.toLowerCase().includes(q) ?? false) ||
        (r.categoryName?.toLowerCase().includes(q) ?? false),
    );
  }, [rows, query]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, query, 25);

  const estCost = useMemo(
    () => filtered.reduce((s, r) => s + r.suggest * r.costPrice, 0),
    [filtered],
  );
  const outCount = useMemo(() => rows.filter((r) => r.stock <= 0).length, [rows]);

  function exportCsv() {
    const header = [
      "produk",
      "kategori",
      "sku",
      "satuan",
      "stok",
      "stok_min",
      "saran_pesan",
      "estimasi_biaya",
    ];
    const out: (string | number)[][] = [header];
    for (const r of filtered) {
      out.push([
        r.label,
        r.categoryName ?? "",
        r.sku ?? "",
        r.unit,
        r.stock,
        r.minStock,
        r.suggest,
        r.suggest * r.costPrice,
      ]);
    }
    downloadText(`perlu-dipesan-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(out));
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Perlu Dipesan</h1>
        <p className="text-sm text-ink-muted">
          Barang dengan stok di bawah ambang minimum, dengan saran isi ulang
        </p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Tile label="Perlu dipesan" value={rows.length.toString()} tone="amber" />
          <Tile label="Stok habis" value={outCount.toString()} tone="red" />
          <Tile label="Estimasi biaya (modal)" value={formatRupiah(estCost)} />
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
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
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 text-right font-semibold">Stok</th>
                <th className="px-4 py-3 text-right font-semibold">Min</th>
                <th className="px-4 py-3 text-right font-semibold">Saran pesan</th>
                <th className="px-4 py-3 text-right font-semibold">Estimasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={6} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Semua stok aman. Tidak ada yang perlu dipesan.
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => (
                  <tr key={r.variantId}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{r.label}</p>
                      {r.sku && <p className="text-xs text-ink-faint tabular-nums">{r.sku}</p>}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{r.categoryName ?? "–"}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`font-semibold tabular-nums ${
                          r.stock <= 0 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {r.stock}
                      </span>{" "}
                      <span className="text-xs text-ink-faint">{r.unit}</span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-muted">{r.minStock}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-brand-600 dark:text-brand-400">
                      {r.suggest} {r.unit}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-muted">
                      {formatRupiah(r.suggest * r.costPrice)}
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
