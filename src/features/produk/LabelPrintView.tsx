import { useMemo, useState } from "react";
import type { ProductWithVariants } from "@/domain/types";
import { formatRupiah } from "@/domain/format";
import { barcode128SVG } from "@/domain/barcode128";
import { ArrowLeftIcon, XIcon } from "@/components";

const LABEL_CAP = 300; // batas jumlah label agar DOM tak meledak

type Pick = {
  variantId: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  sellPrice: number;
};

type BatchItem = Pick & { qty: number };

function flatten(products: ProductWithVariants[]): Pick[] {
  const out: Pick[] = [];
  for (const p of products) {
    if (!p.isActive) continue;
    for (const v of p.variants) {
      if (!v.isActive) continue;
      const label =
        v.variantName && v.variantName !== "Default" ? `${p.name} – ${v.variantName}` : p.name;
      out.push({ variantId: v.id, label, sku: v.sku, barcode: v.barcode, sellPrice: v.sellPrice });
    }
  }
  return out;
}

const COLS: Record<number, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
};

export function LabelPrintView({
  products,
  onClose,
}: {
  products: ProductWithVariants[];
  onClose: () => void;
}) {
  const picks = useMemo(() => flatten(products), [products]);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<BatchItem[]>([]);
  const [cols, setCols] = useState(3);
  const [showName, setShowName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [source, setSource] = useState<"barcode" | "sku">("barcode");

  const present = useMemo(() => new Set(items.map((i) => i.variantId)), [items]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return picks
      .filter(
        (p) =>
          !present.has(p.variantId) &&
          (p.label.toLowerCase().includes(q) ||
            (p.sku?.toLowerCase().includes(q) ?? false) ||
            (p.barcode?.toLowerCase().includes(q) ?? false)),
      )
      .slice(0, 8);
  }, [picks, search, present]);

  function add(p: Pick) {
    setItems((prev) => [...prev, { ...p, qty: 12 }]);
    setSearch("");
  }
  function setQty(variantId: string, qty: number) {
    setItems((prev) => prev.map((i) => (i.variantId === variantId ? { ...i, qty } : i)));
  }
  function remove(variantId: string) {
    setItems((prev) => prev.filter((i) => i.variantId !== variantId));
  }
  function addLowStockShortcut() {
    // Tambah semua yang belum ada (maks 20 teratas) sebagai pintasan isi cepat.
    const toAdd = picks.filter((p) => !present.has(p.variantId)).slice(0, 20);
    setItems((prev) => [...prev, ...toAdd.map((p) => ({ ...p, qty: 12 }))]);
  }

  const totalRequested = useMemo(() => items.reduce((s, i) => s + Math.max(0, i.qty), 0), [items]);

  const labels = useMemo(() => {
    const out: { key: string; label: string; code: string; svg: string; price: number }[] = [];
    for (const it of items) {
      const code =
        source === "sku" ? it.sku || it.barcode || "" : it.barcode || it.sku || "";
      const svg = code ? barcode128SVG(code, { height: 40, moduleWidth: 1.2 }) : "";
      const n = Math.max(0, Math.min(Math.round(it.qty), LABEL_CAP));
      for (let i = 0; i < n && out.length < LABEL_CAP; i++) {
        out.push({ key: `${it.variantId}-${i}`, label: it.label, code, svg, price: it.sellPrice });
      }
    }
    return out;
  }, [items, source]);

  return (
    <div className="min-h-full">
      <header className="no-print flex items-center gap-3 border-b border-line bg-panel px-6 py-4">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Kembali
        </button>
        <div>
          <h1 className="text-xl font-bold">Cetak Label Barcode</h1>
          <p className="text-sm text-ink-muted">Susun label, atur tampilan, lalu cetak</p>
        </div>
      </header>

      <div className="no-print px-6 py-5">
        {/* Tambah barang */}
        <div className="relative mb-3 max-w-xl">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari produk / varian / SKU untuk ditambah…"
            className="w-full rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-card shadow-pop">
              {matches.map((m) => (
                <li key={m.variantId}>
                  <button
                    type="button"
                    onClick={() => add(m)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-ink-faint tabular-nums">
                      {m.barcode ?? m.sku ?? "tanpa kode"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Daftar batch */}
        {items.length === 0 ? (
          <div className="mb-4 rounded-xl border border-dashed border-line bg-card px-4 py-6 text-center text-sm text-ink-faint">
            Belum ada barang. Cari &amp; tambah di atas, atau{" "}
            <button
              type="button"
              onClick={addLowStockShortcut}
              className="font-medium text-brand-600 hover:underline"
            >
              tambah 20 produk teratas
            </button>
            .
          </div>
        ) : (
          <div className="mb-4 overflow-x-auto rounded-xl border border-line bg-card shadow-card">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-2.5 font-semibold">Barang</th>
                  <th className="px-4 py-2.5 font-semibold">Kode</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Jumlah label</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((it) => {
                  const code =
                    source === "sku" ? it.sku || it.barcode : it.barcode || it.sku;
                  return (
                    <tr key={it.variantId}>
                      <td className="px-4 py-2 font-medium">{it.label}</td>
                      <td className="px-4 py-2 font-mono text-xs tabular-nums text-ink-muted">
                        {code ?? <span className="text-amber-600">tanpa kode</span>}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <input
                          value={it.qty}
                          onChange={(e) => setQty(it.variantId, parseInt(e.target.value) || 0)}
                          inputMode="numeric"
                          className="h-9 w-20 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => remove(it.variantId)}
                          aria-label={`Hapus ${it.label}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <XIcon className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Opsi + cetak */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink-muted">Kolom</span>
              <select
                value={cols}
                onChange={(e) => setCols(Number(e.target.value))}
                className="rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
              >
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink-muted">Kode</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as "barcode" | "sku")}
                className="rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
              >
                <option value="barcode">Barcode</option>
                <option value="sku">SKU</option>
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
              Nama
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
              Harga
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-ink-muted tabular-nums">
              {labels.length} label{totalRequested > LABEL_CAP ? ` (dari ${totalRequested}, dibatasi)` : ""}
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={labels.length === 0}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              Cetak
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-ink-faint">
          Tip: di dialog cetak, matikan header/footer browser &amp; atur margin “Minimum”. Barang
          “tanpa kode” hanya mencetak nama/harga.
        </p>
      </div>

      {/* Lembar cetak (preview di layar; satu-satunya yang tampil saat print) */}
      <div className="print-sheet px-6 pb-8">
        {labels.length === 0 ? (
          <p className="no-print py-8 text-center text-sm text-ink-faint">
            Pratinjau label muncul di sini setelah menambah barang.
          </p>
        ) : (
          <div className={`grid gap-2 ${COLS[cols] ?? "grid-cols-3"}`}>
            {labels.map((l) => (
              <div
                key={l.key}
                className="print-label flex flex-col items-center justify-center gap-1 rounded-md border border-line bg-white p-2 text-center text-black"
              >
                {showName && (
                  <p className="line-clamp-2 w-full text-[10px] font-semibold leading-tight">
                    {l.label}
                  </p>
                )}
                {l.svg ? (
                  <div className="barcode-box w-full" dangerouslySetInnerHTML={{ __html: l.svg }} />
                ) : (
                  <div className="py-2 text-[10px] text-ink-faint">tanpa barcode</div>
                )}
                {l.code && <p className="font-mono text-[9px] tracking-wider">{l.code}</p>}
                {showPrice && (
                  <p className="text-xs font-bold tabular-nums">{formatRupiah(l.price)}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
