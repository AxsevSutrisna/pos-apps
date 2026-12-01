import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { formatRupiah } from "@/domain/format";
import { downloadText, toCSV } from "@/domain/csv";
import type { AdjustmentRow } from "@/domain/types";
import { Pagination, ErrorState } from "@/components";

const RANGES = [
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
  { days: 90, label: "90 hari" },
  { days: 0, label: "Semua" },
];

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SusutPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(() =>
    getRepo().then((r) => r.listAdjustments(1000)),
  );
  const all = data ?? [];
  const [days, setDays] = useState(30);
  const [query, setQuery] = useState("");

  const fromMs = useMemo(() => {
    if (days === 0) return 0;
    const d = new Date();
    d.setDate(d.getDate() - (days - 1));
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, [days]);

  const inRange = useMemo(
    () => all.filter((r) => new Date(r.at).getTime() >= fromMs),
    [all, fromMs],
  );

  const summary = useMemo(() => {
    let lossValue = 0;
    let gainValue = 0;
    let lossQty = 0;
    let gainQty = 0;
    const byReason = new Map<string, { out: number; in: number; lossValue: number }>();
    for (const r of inRange) {
      const reason = r.reason ?? "Penyesuaian umum";
      const row = byReason.get(reason) ?? { out: 0, in: 0, lossValue: 0 };
      if (r.qty < 0) {
        lossQty += -r.qty;
        lossValue += -r.qty * r.costPrice;
        row.out += -r.qty;
        row.lossValue += -r.qty * r.costPrice;
      } else {
        gainQty += r.qty;
        gainValue += r.qty * r.costPrice;
        row.in += r.qty;
      }
      byReason.set(reason, row);
    }
    const reasons = [...byReason.entries()]
      .map(([reason, v]) => ({ reason, ...v }))
      .sort((a, b) => b.lossValue - a.lossValue || b.out - a.out);
    return { lossValue, gainValue, lossQty, gainQty, reasons, count: inRange.length };
  }, [inRange]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return inRange;
    return inRange.filter(
      (r) =>
        r.productName.toLowerCase().includes(q) ||
        r.variantName.toLowerCase().includes(q) ||
        (r.reason?.toLowerCase().includes(q) ?? false),
    );
  }, [inRange, query]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, `${days}|${query}`, 25);

  const label = (r: AdjustmentRow) =>
    r.variantName && r.variantName !== "Default" && r.variantName !== "–"
      ? `${r.productName} – ${r.variantName}`
      : r.productName;

  function exportCsv() {
    const header = ["waktu", "produk", "alasan", "mutasi", "satuan", "estimasi_nilai"];
    const out: (string | number)[][] = [header];
    for (const r of filtered) {
      out.push([
        fmtAt(r.at),
        label(r),
        r.reason ?? "",
        r.qty,
        r.unit,
        Math.abs(r.qty) * r.costPrice,
      ]);
    }
    downloadText(`susut-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(out));
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Penyesuaian &amp; Susut</h1>
        <p className="text-sm text-ink-muted">Rekap penyesuaian stok manual &amp; estimasi nilai susut</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">{summary.count} penyesuaian</p>
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  days === r.days ? "bg-card text-ink shadow-card" : "text-ink-muted hover:text-ink"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Ringkasan */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Nilai susut (keluar)" value={formatRupiah(summary.lossValue)} tone="red" />
          <Tile label="Qty keluar" value={`${summary.lossQty}`} tone="red" />
          <Tile label="Nilai koreksi (+)" value={formatRupiah(summary.gainValue)} tone="emerald" />
          <Tile label="Qty masuk (+)" value={`${summary.gainQty}`} tone="emerald" />
        </div>

        {/* Rekap per alasan */}
        {summary.reasons.length > 0 && (
          <div className="mb-5 overflow-x-auto rounded-xl border border-line bg-card shadow-card">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-2.5 font-semibold">Alasan</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Keluar</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Masuk</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Nilai susut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {summary.reasons.map((r) => (
                  <tr key={r.reason}>
                    <td className="px-4 py-2.5 font-medium">{r.reason}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-red-600 dark:text-red-400">
                      {r.out > 0 ? `-${r.out}` : "0"}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                      {r.in > 0 ? `+${r.in}` : "0"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(r.lossValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Filter detail */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari produk / alasan…"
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

        {/* Detail */}
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
                <th className="px-4 py-3 font-semibold">Alasan</th>
                <th className="px-4 py-3 text-right font-semibold">Mutasi</th>
                <th className="px-4 py-3 text-right font-semibold">Estimasi nilai</th>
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
              ) : all.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Belum ada penyesuaian stok manual.
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada penyesuaian pada rentang / pencarian ini.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                      {fmtAt(r.at)}
                    </td>
                    <td className="px-4 py-3 font-medium">{label(r)}</td>
                    <td className="px-4 py-3 text-ink-muted">{r.reason ?? "–"}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        r.qty < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {r.qty > 0 ? "+" : ""}
                      {r.qty} {r.unit}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-muted">
                      {formatRupiah(Math.abs(r.qty) * r.costPrice)}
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
          unit="penyesuaian"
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
  tone?: "red" | "emerald";
}) {
  const valTone =
    tone === "red"
      ? "text-red-600 dark:text-red-400"
      : tone === "emerald"
        ? "text-emerald-600 dark:text-emerald-400"
        : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-card p-4 shadow-card">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${valTone}`}>{value}</p>
    </div>
  );
}
