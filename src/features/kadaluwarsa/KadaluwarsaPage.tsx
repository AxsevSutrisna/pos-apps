import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import type { ProductWithVariants, StockBatchRow } from "@/domain/types";

type FilterKey = "all" | "soon" | "expired";
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "soon", label: "≤ 30 hari" },
  { key: "expired", label: "Sudah lewat" },
];

/** Hari menuju kedaluwarsa (negatif = sudah lewat); null bila tanpa tanggal. */
function daysToExpiry(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(`${dateStr}T00:00:00`);
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

function ExpiryBadge({ days }: { days: number | null }) {
  if (days === null) return <span className="text-ink-faint">—</span>;
  if (days < 0)
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
        Lewat {Math.abs(days)} hari
      </span>
    );
  if (days <= 30)
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
        {days} hari lagi
      </span>
    );
  return (
    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
      Aman
    </span>
  );
}

export function KadaluwarsaPage() {
  const [rows, setRows] = useState<StockBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<StockBatchRow | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then((r) => r.listBatches())
      .then((d) => {
        if (alive) setRows(d);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat batch");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const refresh = () => setTick((t) => t + 1);

  const filtered = useMemo(() => {
    return rows.filter((b) => {
      const days = daysToExpiry(b.expiryDate);
      if (filter === "expired") return days !== null && days < 0;
      if (filter === "soon") return days !== null && days <= 30;
      return true;
    });
  }, [rows, filter]);

  const soonCount = useMemo(
    () => rows.filter((b) => {
      const d = daysToExpiry(b.expiryDate);
      return d !== null && d <= 30 && b.remaining > 0;
    }).length,
    [rows],
  );
  // Stok kedaluwarsa yang MASIH ADA di tangan (sisa FEFO > 0) — perlu perhatian.
  const expiredOnHand = useMemo(
    () =>
      rows.reduce((s, b) => {
        const d = daysToExpiry(b.expiryDate);
        return d !== null && d < 0 && b.remaining > 0 ? s + b.remaining : s;
      }, 0),
    [rows],
  );

  async function doDelete() {
    if (!confirmDelete) return;
    const repo = await getRepo();
    await repo.deleteBatch(confirmDelete.id);
    setConfirmDelete(null);
    refresh();
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Kedaluwarsa</h1>
        <p className="text-sm text-ink-muted">
          Catat batch &amp; tanggal kedaluwarsa, pantau barang yang akan/sudah kedaluwarsa
        </p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  filter === f.key
                    ? "bg-card text-brand-600 shadow-card dark:text-brand-400"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {f.label}
                {f.key === "soon" && soonCount > 0 ? ` · ${soonCount}` : ""}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            {expiredOnHand > 0 && (
              <span className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                {expiredOnHand} unit kedaluwarsa masih di tangan
              </span>
            )}
            <button
              onClick={() => setAddOpen(true)}
              className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Tambah batch
            </button>
          </div>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {filter === "all" ? "Belum ada batch tercatat." : "Tidak ada batch pada filter ini."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Produk</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Batch</th>
                  <th className="px-4 py-2.5">Kedaluwarsa</th>
                  <th className="px-4 py-2.5 text-right">Sisa</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((b) => {
                  const days = daysToExpiry(b.expiryDate);
                  const vName = b.variantName && b.variantName !== "Default" ? ` · ${b.variantName}` : "";
                  return (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5 font-medium">
                        {b.productName}
                        <span className="text-ink-muted">{vName}</span>
                      </td>
                      <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">
                        {b.batchNo ?? "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-ink-muted">{b.expiryDate ?? "—"}</span>
                          {b.remaining === 0 ? (
                            <span className="rounded-full bg-subtle px-2 py-0.5 text-xs text-ink-faint">
                              habis
                            </span>
                          ) : (
                            <ExpiryBadge days={days} />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {b.remaining === 0 ? (
                          <span className="text-ink-faint">0</span>
                        ) : (
                          <span className="font-medium">{b.remaining}</span>
                        )}
                        {b.remaining !== b.qty && (
                          <span className="block text-[11px] text-ink-faint">dari {b.qty}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => setConfirmDelete(b)}
                          className="rounded-lg px-2 py-1 text-xs font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-xs text-ink-faint">
          Catatan: kolom <b>Sisa</b> dihitung otomatis secara FEFO (kedaluwarsa terdekat terpakai
          lebih dulu) dari stok terkini varian. Batch bertanda <i>habis</i> sudah terjual menurut
          rekonsiliasi ini.
        </p>
      </div>

      {addOpen && (
        <AddBatchDialog
          onClose={() => setAddOpen(false)}
          onDone={() => {
            setAddOpen(false);
            refresh();
          }}
        />
      )}

      {confirmDelete && (
        <Modal
          title="Hapus batch?"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={doDelete}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700"
              >
                Hapus
              </button>
            </>
          }
        >
          <p className="text-sm text-ink-muted">
            Hapus batch {confirmDelete.productName}
            {confirmDelete.batchNo ? ` (${confirmDelete.batchNo})` : ""}?
          </p>
        </Modal>
      )}
    </div>
  );
}

function AddBatchDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [catalog, setCatalog] = useState<ProductWithVariants[]>([]);
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.listCatalog())
      .then((d) => {
        if (alive) setCatalog(d.filter((p) => p.isActive));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const product = catalog.find((p) => p.id === productId);
  const variants = product?.variants ?? [];

  // Pilih varian otomatis saat produk berganti (varian pertama).
  useEffect(() => {
    if (product && variants.length) setVariantId(variants[0].id);
    else setVariantId("");
  }, [productId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!variantId) {
      setErr("Pilih produk & varian dulu");
      return;
    }
    if (!expiryDate && !batchNo.trim()) {
      setErr("Isi minimal tanggal kedaluwarsa atau nomor batch");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.addStockBatch({
        variantId,
        batchNo,
        expiryDate: expiryDate || null,
        qty: parseInt(qty.replace(/[^\d]/g, ""), 10) || 0,
        note,
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Tambah batch"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan" />}
    >
      <div className="space-y-3">
        <Field label="Produk *">
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="">— pilih produk —</option>
            {catalog.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {variants.length > 1 && (
          <Field label="Varian">
            <select
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.variantName}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="No. batch">
            <Input value={batchNo} onChange={setBatchNo} placeholder="opsional" />
          </Field>
          <Field label="Qty">
            <input
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ""))}
              inputMode="numeric"
              placeholder="0"
              aria-label="Qty batch"
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            />
          </Field>
        </div>
        <Field label="Tanggal kedaluwarsa">
          <input
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          />
        </Field>
        <Field label="Catatan">
          <Input value={note} onChange={setNote} placeholder="opsional" />
        </Field>
      </div>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}
