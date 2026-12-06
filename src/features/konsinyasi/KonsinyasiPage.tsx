import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { formatRupiah } from "@/domain/format";
import { ErrorState, Field, Input, Modal, ModalFooter, XIcon } from "@/components";
import type {
  ConsignmentDetail,
  ConsignmentRow,
  ConsignmentStatus,
  ProductWithVariants,
  Supplier,
} from "@/domain/types";

type Filter = "OPEN" | "SETTLED" | "ALL";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "OPEN", label: "Berjalan" },
  { key: "SETTLED", label: "Selesai" },
  { key: "ALL", label: "Semua" },
];

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function KonsinyasiPage() {
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [rows, setRows] = useState<ConsignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then((r) => r.listConsignments(filter === "ALL" ? undefined : { status: filter as ConsignmentStatus }))
      .then((d) => {
        if (alive) setRows(d);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat konsinyasi");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [filter, tick]);

  const refresh = () => setTick((t) => t + 1);
  const openValue = useMemo(
    () => rows.filter((r) => r.status === "OPEN").reduce((s, r) => s + r.estValue, 0),
    [rows],
  );

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Konsinyasi / Titip Jual</h1>
        <p className="text-sm text-ink-muted">
          Terima barang titipan, lalu selesaikan: sisa dikembalikan, yang terjual jadi hutang
        </p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-xl border border-line bg-subtle p-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={[
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                  filter === f.key ? "bg-card text-ink shadow-card" : "text-ink-muted hover:text-ink",
                ].join(" ")}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            {openValue > 0 && (
              <span className="text-sm text-ink-muted">
                Nilai titipan berjalan:{" "}
                <span className="font-semibold text-ink">{formatRupiah(openValue)}</span>
              </span>
            )}
            <button
              onClick={() => setFormOpen(true)}
              className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Terima titipan
            </button>
          </div>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {filter === "OPEN" ? "Tidak ada titipan berjalan." : "Belum ada data."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Nomor</th>
                  <th className="px-4 py-2.5">Consignor</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Tanggal</th>
                  <th className="px-4 py-2.5 text-right">Item</th>
                  <th className="px-4 py-2.5 text-right">Nilai titipan</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setDetailId(c.id)}
                    className="cursor-pointer transition hover:bg-subtle"
                  >
                    <td className="px-4 py-2.5 font-medium tabular-nums">{c.number}</td>
                    <td className="px-4 py-2.5">
                      {c.supplierName ?? "—"}
                      {c.status === "SETTLED" && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          Selesai
                        </span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 text-ink-muted tabular-nums sm:table-cell">
                      {fmtDate(c.at)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">
                      {c.itemCount} · {c.totalQty} unit
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(c.estValue)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-ink-faint">Detail →</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen && (
        <ConsignmentFormDialog
          onClose={() => setFormOpen(false)}
          onDone={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}
      {detailId && (
        <ConsignmentDetailDialog
          consignmentId={detailId}
          onClose={() => setDetailId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

type FormLine = { variantId: string; label: string; qty: string; unitPrice: string };

function ConsignmentFormDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [catalog, setCatalog] = useState<ProductWithVariants[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<FormLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then(async (r) => {
        const [s, c] = await Promise.all([r.listSuppliers(), r.listCatalog()]);
        if (!alive) return;
        setSuppliers(s);
        setCatalog(c.filter((p) => p.isActive));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const picks = useMemo(() => {
    const out: { variantId: string; label: string; cost: number }[] = [];
    for (const p of catalog)
      for (const v of p.variants) {
        if (!v.isActive) continue;
        out.push({
          variantId: v.id,
          label: v.variantName && v.variantName !== "Default" ? `${p.name} – ${v.variantName}` : p.name,
          cost: v.costPrice,
        });
      }
    return out;
  }, [catalog]);

  const present = useMemo(() => new Set(lines.map((l) => l.variantId)), [lines]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return picks.filter((p) => !present.has(p.variantId) && p.label.toLowerCase().includes(q)).slice(0, 8);
  }, [picks, search, present]);

  const total = useMemo(
    () => lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0),
    [lines],
  );

  function addLine(p: { variantId: string; label: string; cost: number }) {
    setLines((prev) => [...prev, { variantId: p.variantId, label: p.label, qty: "1", unitPrice: String(p.cost || 0) }]);
    setSearch("");
  }
  function patch(variantId: string, upd: Partial<FormLine>) {
    setLines((prev) => prev.map((l) => (l.variantId === variantId ? { ...l, ...upd } : l)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supplierId) {
      setErr("Pilih consignor (pemilik barang)");
      return;
    }
    if (!lines.length) {
      setErr("Tambahkan minimal satu barang");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.createConsignment({
        supplierId,
        note: note || undefined,
        userId: user?.id,
        items: lines.map((l) => ({
          variantId: l.variantId,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
        })),
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Terima titipan"
      subtitle="Barang masuk stok, hutang baru muncul saat settlement"
      size="lg"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label={`Simpan · ${formatRupiah(total)}`} />}
    >
      <div className="space-y-3">
        <Field label="Consignor (pemilik barang) *">
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="">Pilih supplier…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>

        <div className="relative">
          <Field label="Tambah barang">
            <Input value={search} onChange={setSearch} placeholder="Cari nama / varian…" />
          </Field>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-line bg-card shadow-pop">
              {matches.map((m) => (
                <li key={m.variantId}>
                  <button
                    type="button"
                    onClick={() => addLine(m)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-ink-faint">HPP {formatRupiah(m.cost)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-3 py-2">Barang</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Harga titip</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {lines.map((l) => (
                  <tr key={l.variantId}>
                    <td className="px-3 py-2 font-medium">{l.label}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        value={l.qty}
                        onChange={(e) => patch(l.variantId, { qty: e.target.value.replace(/[^\d]/g, "") })}
                        inputMode="numeric"
                        className="h-9 w-16 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        value={l.unitPrice}
                        onChange={(e) => patch(l.variantId, { unitPrice: e.target.value.replace(/[^\d]/g, "") })}
                        inputMode="numeric"
                        className="h-9 w-28 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                        aria-label={`Hapus ${l.label}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <XIcon className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Field label="Catatan (opsional)">
          <Input value={note} onChange={setNote} placeholder="mis. nota titipan" />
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

function ConsignmentDetailDialog({
  consignmentId,
  onClose,
  onChanged,
}: {
  consignmentId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const [detail, setDetail] = useState<ConsignmentDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);
  const [returned, setReturned] = useState<Record<string, string>>({});
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.getConsignment(consignmentId))
      .then((d) => {
        if (alive) setDetail(d);
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : "Gagal memuat");
      });
    return () => {
      alive = false;
    };
  }, [consignmentId]);

  const owed = useMemo(() => {
    if (!detail) return 0;
    return detail.items.reduce((s, it) => {
      const ret = Math.min(Math.max(0, parseInt(returned[it.id] ?? "0", 10) || 0), it.qty);
      return s + (it.qty - ret) * it.unitPrice;
    }, 0);
  }, [detail, returned]);

  async function doSettle() {
    if (!detail) return;
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.settleConsignment({
        id: detail.id,
        userId: user?.id,
        dueDate: dueDate || null,
        returns: detail.items.map((it) => ({
          itemId: it.id,
          returnedQty: parseInt(returned[it.id] ?? "0", 10) || 0,
        })),
      });
      onChanged();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyelesaikan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={detail?.number ?? "Konsinyasi"}
      subtitle={detail?.supplierName ?? undefined}
      size="lg"
      onClose={onClose}
    >
      {err && !detail ? (
        <ErrorState message={err} />
      ) : !detail ? (
        <p className="py-6 text-center text-sm text-ink-faint">Memuat…</p>
      ) : (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-3 py-2">Barang</th>
                  <th className="px-3 py-2 text-right">Dititip</th>
                  <th className="px-3 py-2 text-right">Harga titip</th>
                  {settling ? (
                    <th className="px-3 py-2 text-right">Dikembalikan</th>
                  ) : detail.status === "SETTLED" ? (
                    <th className="px-3 py-2 text-right">Terjual / Kembali</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {detail.items.map((it) => (
                  <tr key={it.id}>
                    <td className="px-3 py-2 font-medium">{it.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{it.qty}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatRupiah(it.unitPrice)}</td>
                    {settling ? (
                      <td className="px-3 py-2 text-right">
                        <input
                          value={returned[it.id] ?? ""}
                          onChange={(e) =>
                            setReturned((prev) => ({
                              ...prev,
                              [it.id]: e.target.value.replace(/[^\d]/g, ""),
                            }))
                          }
                          inputMode="numeric"
                          placeholder="0"
                          aria-label={`Dikembalikan ${it.name}`}
                          className="h-9 w-16 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                        />
                      </td>
                    ) : detail.status === "SETTLED" ? (
                      <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                        {it.qtySold} / {it.qtyReturned}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {detail.status === "OPEN" && !settling && (
            <button
              onClick={() => setSettling(true)}
              className="w-full rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Selesaikan (hitung & tagih)
            </button>
          )}

          {settling && (
            <div className="space-y-3 rounded-xl border border-line bg-card p-4">
              <p className="text-sm text-ink-muted">
                Isi jumlah yang dikembalikan ke consignor; sisanya dianggap terjual dan menjadi hutang.
              </p>
              <Field label="Jatuh tempo hutang (opsional)">
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                />
              </Field>
              <div className="flex items-baseline justify-between rounded-xl bg-app px-4 py-3">
                <span className="text-sm text-ink-muted">Hutang terbentuk (terjual)</span>
                <span className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatRupiah(owed)}
                </span>
              </div>
              {err && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
                  {err}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setSettling(false)}
                  disabled={busy}
                  className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium transition hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  onClick={doSettle}
                  disabled={busy}
                  className="flex-1 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? "Memproses…" : "Konfirmasi settlement"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
