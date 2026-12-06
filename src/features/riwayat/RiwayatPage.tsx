import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { formatRupiah } from "@/domain/format";
import { formatReceiptText, type ReceiptData } from "@/domain/receipt";
import { printReceiptSystem, printReceiptWithPrefs } from "@/services/printing";
import { recordAudit } from "@/services/audit";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import {
  DEFAULT_PRINT_PREFS,
  DEFAULT_RECEIPT_CONFIG,
  type PayMethod,
  type PrinterConfig,
  type PrintPrefs,
  type ReceiptConfig,
  type SaleDetail,
  type SaleListRow,
  type SaleStatus,
  type StoreInfo,
} from "@/domain/types";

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

const STATUS_BADGE: Record<SaleStatus, { label: string; className: string }> = {
  COMPLETED: { label: "Selesai", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  RETURNED: { label: "Retur", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  VOID: { label: "Void", className: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" },
  HELD: { label: "Tertahan", className: "bg-subtle text-ink-muted" },
};

function StatusBadge({ status }: { status: SaleStatus }) {
  const b = STATUS_BADGE[status];
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span>
  );
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RiwayatPage() {
  const [days, setDays] = useState(7);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<SaleListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);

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
    setLoadError(null);
    getRepo()
      .then((r) => r.listSales({ fromISO: from, toISO: to, limit: 300 }))
      .then((data) => {
        if (alive) setRows(data);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat riwayat");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [from, to, tick]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.number.toLowerCase().includes(q));
  }, [rows, query]);

  const refresh = () => setTick((t) => t + 1);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Riwayat Transaksi</h1>
        <p className="text-sm text-ink-muted">Lihat transaksi, void, dan retur penjualan</p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  days === r.days
                    ? "bg-card text-brand-600 shadow-card dark:text-brand-400"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="w-full max-w-xs">
            <Input value={query} onChange={setQuery} placeholder="Cari nomor nota…" aria-label="Cari nomor nota" />
          </div>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {query ? "Nomor nota tidak ditemukan." : "Belum ada transaksi pada rentang ini."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Nomor</th>
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Kasir</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setDetailId(r.id)}
                    className="cursor-pointer transition hover:bg-subtle"
                  >
                    <td className="px-4 py-2.5 font-medium">{r.number}</td>
                    <td className="px-4 py-2.5 tabular-nums text-ink-muted">{fmtTime(r.at)}</td>
                    <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">
                      {r.cashierName ?? "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detailId && (
        <SaleDetailDialog
          saleId={detailId}
          onClose={() => setDetailId(null)}
          onChanged={() => {
            refresh();
            setDetailId(null);
          }}
        />
      )}
    </div>
  );
}

type DialogMode = "view" | "return" | "void";

function SaleDetailDialog({
  saleId,
  onClose,
  onChanged,
}: {
  saleId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { user, can } = useAuth();
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [printEnv, setPrintEnv] = useState<{
    store: StoreInfo;
    printer: PrinterConfig | null;
    receiptCfg: ReceiptConfig;
    printPrefs: PrintPrefs;
  } | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [mode, setMode] = useState<DialogMode>("view");
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  const [printStatus, setPrintStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [showReceiptPreview, setShowReceiptPreview] = useState(false);

  // Form retur
  const [retQty, setRetQty] = useState<Record<string, number>>({});
  const [retMethod, setRetMethod] = useState<PayMethod>("CASH");
  const [reason, setReason] = useState("");

  // Void & retur oleh non-manajer butuh persetujuan (PIN) manajer.
  const isManager = can("pengaturan.manage");
  const [managerPin, setManagerPin] = useState("");

  useEffect(() => {
    let alive = true;
    getRepo()
      .then(async (r) => {
        const [d, store, printer, receiptCfg, printPrefs] = await Promise.all([
          r.getSaleDetail(saleId),
          r.getStore(),
          r.getPrinterConfig(),
          r.getReceiptConfig(),
          r.getPrintPrefs(),
        ]);
        if (alive) {
          setDetail(d);
          setPrintEnv({ store, printer, receiptCfg, printPrefs });
        }
      })
      .catch((e) => {
        if (alive) setLoadErr(e instanceof Error ? e.message : "Gagal memuat detail");
      });
    return () => {
      alive = false;
    };
  }, [saleId]);

  const receiptData = useMemo<ReceiptData | null>(() => {
    if (!detail) return null;
    return {
      store: printEnv?.store ?? { name: "Toko" },
      number: detail.number,
      at: new Date(detail.at),
      cashier: detail.cashierName ?? undefined,
      items: detail.items.map((it) => ({
        name: it.name,
        qty: it.qty,
        price: it.price,
        lineTotal: it.lineTotal,
      })),
      subtotal: detail.subtotal,
      discount: detail.discount,
      tax: detail.tax,
      total: detail.total,
      payments: detail.payments,
      paid: detail.paid,
      change: detail.change,
      isCopy: true,
    };
  }, [detail, printEnv]);

  const receiptText = useMemo(() => {
    if (!receiptData) return "";
    return formatReceiptText(receiptData, printEnv?.receiptCfg ?? DEFAULT_RECEIPT_CONFIG);
  }, [receiptData, printEnv]);

  async function doReprint() {
    if (!receiptData) return;
    const prefs = printEnv?.printPrefs ?? DEFAULT_PRINT_PREFS;
    setPrintStatus(null);
    if (prefs.method === "none") {
      setShowReceiptPreview(true);
      setPrintStatus({
        ok: true,
        text: "Mode cetak diatur 'Tanpa cetak'. Gunakan pratinjau atau dialog sistem di bawah.",
      });
      return;
    }
    setPrintBusy(true);
    try {
      const res = await printReceiptWithPrefs(receiptData, {
        printer: printEnv?.printer ?? null,
        receiptConfig: printEnv?.receiptCfg,
        printPrefs: prefs,
      });
      if (res.status === "error") {
        setShowReceiptPreview(true);
        setPrintStatus({
          ok: false,
          text: res.note ?? "Gagal mencetak struk.",
        });
      } else {
        setPrintStatus({
          ok: true,
          text: res.status === "printed" ? "Struk salinan tercetak." : res.note ?? "Dialog cetak dibuka.",
        });
      }
    } finally {
      setPrintBusy(false);
    }
  }

  const returnable = useMemo(
    () => (detail ? detail.items.filter((it) => it.qty - it.returnedQty > 0) : []),
    [detail],
  );

  const refundPreview = useMemo(() => {
    if (!detail) return 0;
    let sum = 0;
    for (const it of detail.items) {
      const q = retQty[it.id] ?? 0;
      if (q > 0) sum += Math.round(it.lineTotal / it.qty) * q;
    }
    return sum;
  }, [detail, retQty]);

  const retCount = Object.values(retQty).reduce((s, q) => s + q, 0);

  /** Persetujuan manajer: manajer langsung lolos; selain itu wajib PIN manajer valid. */
  async function resolveApprover(): Promise<
    { ok: true; approvedBy: string | null } | { ok: false; error: string }
  > {
    if (isManager) return { ok: true, approvedBy: null };
    const pin = managerPin.trim();
    if (!pin) return { ok: false, error: "Butuh persetujuan manajer: masukkan PIN manajer" };
    const repo = await getRepo();
    const mgr = await repo.verifyManagerPin(pin);
    if (!mgr) return { ok: false, error: "PIN manajer salah atau tidak berwenang menyetujui" };
    return { ok: true, approvedBy: mgr.name };
  }

  async function doVoid() {
    if (!detail) return;
    setBusy(true);
    setActionErr(null);
    try {
      const appr = await resolveApprover();
      if (!appr.ok) {
        setActionErr(appr.error);
        setBusy(false);
        return;
      }
      const repo = await getRepo();
      await repo.voidSale(saleId, reason.trim() || undefined);
      await recordAudit({
        userId: user?.id ?? null,
        userName: user?.name ?? null,
        action: "VOID_SALE",
        detail: `${detail.number} · ${formatRupiah(detail.total)}${reason.trim() ? ` · ${reason.trim()}` : ""}`,
        refType: "SALE",
        refId: saleId,
        approvedBy: appr.approvedBy,
      });
      onChanged();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Gagal memvoid transaksi");
      setBusy(false);
    }
  }

  async function doReturn() {
    if (!detail) return;
    const items = Object.entries(retQty)
      .filter(([, q]) => q > 0)
      .map(([saleItemId, qty]) => ({ saleItemId, qty }));
    if (!items.length) {
      setActionErr("Pilih minimal satu item untuk diretur");
      return;
    }
    setBusy(true);
    setActionErr(null);
    try {
      const appr = await resolveApprover();
      if (!appr.ok) {
        setActionErr(appr.error);
        setBusy(false);
        return;
      }
      const repo = await getRepo();
      const res = await repo.createSaleReturn({
        originalSaleId: saleId,
        items,
        method: retMethod,
        reason: reason.trim() || undefined,
        cashierId: user?.id,
      });
      await recordAudit({
        userId: user?.id ?? null,
        userName: user?.name ?? null,
        action: "RETURN_SALE",
        detail: `${detail.number} → ${res.number} · ${formatRupiah(res.total)}`,
        refType: "SALE",
        refId: saleId,
        approvedBy: appr.approvedBy,
      });
      onChanged();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Gagal memproses retur");
      setBusy(false);
    }
  }

  if (loadErr) {
    return (
      <Modal title="Detail transaksi" onClose={onClose}>
        <ErrorState message={loadErr} />
      </Modal>
    );
  }
  if (!detail) {
    return (
      <Modal title="Detail transaksi" onClose={onClose}>
        <p className="py-6 text-center text-sm text-ink-faint">Memuat…</p>
      </Modal>
    );
  }

  const canModify = detail.status === "COMPLETED";
  const hasReturns = detail.items.some((it) => it.returnedQty > 0);

  // ---- Mode: konfirmasi void ----
  if (mode === "void") {
    return (
      <Modal
        title={`Void ${detail.number}?`}
        subtitle="Transaksi dibatalkan & stok dikembalikan"
        onClose={() => setMode("view")}
        busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          doVoid();
        }}
        footer={
          <>
            <button
              type="button"
              onClick={() => setMode("view")}
              className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              {busy ? "Memproses…" : "Ya, void"}
            </button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          Transaksi <span className="font-semibold text-ink">{detail.number}</span> senilai{" "}
          <span className="font-semibold text-ink">{formatRupiah(detail.total)}</span> akan
          dibatalkan. Stok barang dikembalikan dan transaksi tidak lagi dihitung di laporan.
        </p>
        <div className="mt-4">
          <Field label="Alasan (opsional)">
            <Input value={reason} onChange={setReason} placeholder="mis. salah input" autoFocus />
          </Field>
        </div>
        {!isManager && (
          <div className="mt-3">
            <Field label="PIN manajer (persetujuan void)">
              <input
                type="password"
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value)}
                inputMode="numeric"
                placeholder="PIN manajer/owner"
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
            <p className="mt-1 text-xs text-ink-faint">Void butuh persetujuan manajer.</p>
          </div>
        )}
        {actionErr && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
            {actionErr}
          </p>
        )}
      </Modal>
    );
  }

  // ---- Mode: form retur sebagian ----
  if (mode === "return") {
    return (
      <Modal
        title={`Retur ${detail.number}`}
        subtitle="Pilih item & jumlah yang diretur"
        size="lg"
        onClose={() => setMode("view")}
        busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          doReturn();
        }}
        footer={<ModalFooter pending={busy} onClose={() => setMode("view")} label={`Proses retur · ${formatRupiah(refundPreview)}`} />}
      >
        {returnable.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-faint">
            Semua item pada nota ini sudah diretur.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {returnable.map((it) => {
                const avail = it.qty - it.returnedQty;
                const q = retQty[it.id] ?? 0;
                const setQ = (n: number) =>
                  setRetQty((prev) => ({ ...prev, [it.id]: Math.max(0, Math.min(avail, n)) }));
                const unitNet = Math.round(it.lineTotal / it.qty);
                return (
                  <li key={it.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{it.name}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {formatRupiah(unitNet)} / {it.unitName} · bisa diretur {avail}
                        {it.returnedQty > 0 ? ` (sudah ${it.returnedQty})` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <StepBtn onClick={() => setQ(q - 1)} disabled={q <= 0} label="Kurangi">
                        −
                      </StepBtn>
                      <input
                        value={q === 0 ? "" : String(q)}
                        onChange={(e) => setQ(parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)}
                        inputMode="numeric"
                        aria-label={`Qty retur ${it.name}`}
                        placeholder="0"
                        className="h-9 w-12 rounded-lg border border-line bg-subtle text-center text-sm tabular-nums text-ink outline-none focus:border-brand-500 focus:bg-card"
                      />
                      <StepBtn onClick={() => setQ(q + 1)} disabled={q >= avail} label="Tambah">
                        +
                      </StepBtn>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="Metode pengembalian">
                <select
                  value={retMethod}
                  onChange={(e) => setRetMethod(e.target.value as PayMethod)}
                  className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                >
                  {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Alasan (opsional)">
                <Input value={reason} onChange={setReason} placeholder="mis. barang rusak" />
              </Field>
            </div>

            <div className="mt-4 flex items-baseline justify-between rounded-xl bg-app px-4 py-3">
              <span className="text-sm text-ink-muted">Dana dikembalikan ({retCount} item)</span>
              <span className="text-xl font-bold tabular-nums text-brand-600 dark:text-brand-400">
                {formatRupiah(refundPreview)}
              </span>
            </div>

            {!isManager && (
              <div className="mt-3">
                <Field label="PIN manajer (persetujuan retur)">
                  <input
                    type="password"
                    value={managerPin}
                    onChange={(e) => setManagerPin(e.target.value)}
                    inputMode="numeric"
                    placeholder="PIN manajer/owner"
                    className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                  />
                </Field>
                <p className="mt-1 text-xs text-ink-faint">Retur butuh persetujuan manajer.</p>
              </div>
            )}

            {actionErr && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
                {actionErr}
              </p>
            )}
          </>
        )}
      </Modal>
    );
  }

  // ---- Mode: lihat detail ----
  return (
    <Modal
      title={detail.number}
      subtitle={`${fmtTime(detail.at)}${detail.cashierName ? ` · ${detail.cashierName}` : ""}`}
      size="lg"
      onClose={onClose}
    >
      <div className="mb-3 flex items-center gap-2">
        <StatusBadge status={detail.status} />
        {detail.refNumber && (
          <span className="text-xs text-ink-muted">Retur dari {detail.refNumber}</span>
        )}
      </div>

      <ul className="divide-y divide-line rounded-xl border border-line">
        {detail.items.map((it) => (
          <li key={it.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{it.name}</p>
              <p className="text-xs text-ink-muted tabular-nums">
                {formatRupiah(it.price)} × {it.qty}
                {it.discount ? ` · diskon ${formatRupiah(Math.abs(it.discount))}` : ""}
                {it.returnedQty > 0 ? ` · diretur ${it.returnedQty}` : ""}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums">
              {formatRupiah(it.lineTotal)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 space-y-1 tabular-nums">
        <SummaryRow label="Subtotal" value={formatRupiah(detail.subtotal)} />
        {detail.discount !== 0 && (
          <SummaryRow label="Diskon" value={formatRupiah(detail.discount)} />
        )}
        {detail.tax !== 0 && <SummaryRow label="Pajak" value={formatRupiah(detail.tax)} />}
        <div className="flex items-baseline justify-between pt-1">
          <span className="text-sm font-semibold">Total</span>
          <span className="text-lg font-bold">{formatRupiah(detail.total)}</span>
        </div>
        {detail.payments.map((p, i) => (
          <SummaryRow key={i} label={`Bayar · ${METHOD_LABEL[p.method]}`} value={formatRupiah(p.amount)} muted />
        ))}
        {detail.change !== 0 && (
          <SummaryRow label="Kembalian" value={formatRupiah(detail.change)} muted />
        )}
      </div>

      {detail.note && (
        <p className="mt-3 rounded-lg bg-subtle px-3 py-2 text-xs text-ink-muted">{detail.note}</p>
      )}

      {detail.status !== "HELD" && (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={doReprint}
              disabled={printBusy}
              className="flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              {printBusy ? "Mencetak…" : "Cetak Ulang Struk"}
            </button>
            <button
              type="button"
              onClick={() => setShowReceiptPreview((v) => !v)}
              className="rounded-xl border border-line px-3.5 py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
            >
              {showReceiptPreview ? "Tutup pratinjau" : "Pratinjau"}
            </button>
          </div>
          {printStatus && (
            <p
              role={printStatus.ok ? "status" : "alert"}
              className={`rounded-lg px-3 py-2 text-xs font-medium ${
                printStatus.ok
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"
              }`}
            >
              {printStatus.text}
            </p>
          )}
          {showReceiptPreview && receiptText && (
            <div className="rounded-xl border border-line bg-subtle p-3">
              <pre className="max-h-56 overflow-auto whitespace-pre font-mono text-xs leading-relaxed text-ink">
                {receiptText}
              </pre>
              <button
                type="button"
                onClick={() => {
                  printReceiptSystem(receiptText);
                  setPrintStatus({ ok: true, text: "Dialog cetak dibuka." });
                }}
                className="mt-2 w-full rounded-lg border border-line bg-card py-2 text-xs font-semibold text-ink transition hover:bg-app"
              >
                Cetak via dialog sistem
              </button>
            </div>
          )}
        </div>
      )}

      {canModify ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setReason("");
              setActionErr(null);
              setMode("return");
            }}
            className="flex-1 rounded-xl border border-line py-2.5 text-sm font-semibold text-ink transition hover:bg-subtle"
          >
            Retur sebagian
          </button>
          {!hasReturns && (
            <button
              type="button"
              onClick={() => {
                setReason("");
                setActionErr(null);
                setMode("void");
              }}
              className="flex-1 rounded-xl border border-red-200 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              Void
            </button>
          )}
        </div>
      ) : (
        <p className="mt-5 rounded-lg bg-subtle px-3 py-2 text-center text-xs text-ink-muted">
          Transaksi {STATUS_BADGE[detail.status].label.toLowerCase()} tidak dapat divoid atau diretur
          lagi.
        </p>
      )}
    </Modal>
  );
}

function SummaryRow({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className={muted ? "text-ink-muted" : ""}>{value}</span>
    </div>
  );
}

function StepBtn({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-lg font-semibold text-ink-muted transition hover:bg-subtle hover:text-ink disabled:opacity-40"
    >
      {children}
    </button>
  );
}
