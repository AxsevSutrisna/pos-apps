import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { recordAudit } from "@/services/audit";
import { formatRupiah } from "@/domain/format";
import { ErrorState, Field, Modal, ModalFooter } from "@/components";
import type { PayMethod, PayablePaymentRow, PayableRow, PayableStatus } from "@/domain/types";

const METHODS: PayMethod[] = ["CASH", "QRIS", "CARD"];
const METHOD_LABEL: Record<PayMethod, string> = { CASH: "Tunai", QRIS: "QRIS", CARD: "Kartu/Transfer" };

type Filter = "OPEN" | "PAID" | "ALL";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "OPEN", label: "Belum lunas" },
  { key: "PAID", label: "Lunas" },
  { key: "ALL", label: "Semua" },
];

function todayStr(): string {
  return new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD lokal
}

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDueDate(ymd: string): string {
  // ymd = YYYY-MM-DD; render tanpa jam.
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function HutangPage() {
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [rows, setRows] = useState<PayableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [payFor, setPayFor] = useState<PayableRow | null>(null);
  const [detailFor, setDetailFor] = useState<PayableRow | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then((r) => r.listPayables(filter === "ALL" ? undefined : { status: filter as PayableStatus }))
      .then((d) => {
        if (alive) setRows(d);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat hutang");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [filter, tick]);

  const refresh = () => setTick((t) => t + 1);
  const today = todayStr();

  const totalOutstanding = useMemo(
    () => rows.filter((r) => r.status === "OPEN").reduce((s, r) => s + r.remaining, 0),
    [rows],
  );
  const overdueCount = useMemo(
    () => rows.filter((r) => r.status === "OPEN" && r.dueDate && r.dueDate < today).length,
    [rows, today],
  );

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Hutang Supplier</h1>
        <p className="text-sm text-ink-muted">Pembelian kredit/tempo &amp; pembayaran ke supplier</p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-card px-4 py-3">
            <p className="text-xs text-ink-muted">Total hutang berjalan</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatRupiah(totalOutstanding)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-card px-4 py-3">
            <p className="text-xs text-ink-muted">Jatuh tempo terlewat</p>
            <p
              className={[
                "mt-0.5 text-lg font-bold tabular-nums",
                overdueCount > 0 ? "text-red-600 dark:text-red-400" : "text-ink",
              ].join(" ")}
            >
              {overdueCount} tagihan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-subtle p-1">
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

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {filter === "OPEN" ? "Tidak ada hutang berjalan." : "Belum ada data."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Supplier</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Pembelian</th>
                  <th className="px-4 py-2.5">Jatuh tempo</th>
                  <th className="px-4 py-2.5 text-right">Sisa</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const overdue = r.status === "OPEN" && r.dueDate != null && r.dueDate < today;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setDetailFor(r)}
                      className="cursor-pointer transition hover:bg-subtle"
                    >
                      <td className="px-4 py-2.5 font-medium">
                        {r.supplierName ?? "Tanpa supplier"}
                        {r.status === "PAID" && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            Lunas
                          </span>
                        )}
                      </td>
                      <td className="hidden px-4 py-2.5 text-ink-muted tabular-nums sm:table-cell">
                        {r.purchaseNumber ?? "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        {r.dueDate ? (
                          <span
                            className={
                              overdue
                                ? "font-semibold text-red-600 dark:text-red-400"
                                : "text-ink-muted"
                            }
                          >
                            {fmtDueDate(r.dueDate)}
                            {overdue && " · telat"}
                          </span>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {r.status === "OPEN" ? (
                          <span className="font-semibold text-amber-600 dark:text-amber-400">
                            {formatRupiah(r.remaining)}
                          </span>
                        ) : (
                          <span className="text-ink-faint">{formatRupiah(r.amount)}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {r.status === "OPEN" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setPayFor(r);
                            }}
                            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"
                          >
                            Bayar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {payFor && (
        <PaySupplierDialog
          payable={payFor}
          onClose={() => setPayFor(null)}
          onDone={() => {
            setPayFor(null);
            refresh();
          }}
        />
      )}
      {detailFor && (
        <PayableDetailDialog
          payable={detailFor}
          onClose={() => setDetailFor(null)}
          onPay={(p) => {
            setDetailFor(null);
            setPayFor(p);
          }}
        />
      )}
    </div>
  );
}

function PaySupplierDialog({
  payable,
  onClose,
  onDone,
}: {
  payable: PayableRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const { user } = useAuth();
  const [amount, setAmount] = useState(payable.remaining);
  const [method, setMethod] = useState<PayMethod>("CASH");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.paySupplier({ payableId: payable.id, amount, method, userId: user?.id });
      await recordAudit({
        userId: user?.id ?? null,
        userName: user?.name ?? null,
        action: "PAY_SUPPLIER",
        detail: `${payable.supplierName ?? "Supplier"} · ${formatRupiah(amount)} (${method})`,
        refType: "PAYABLE",
        refId: payable.id,
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan pembayaran");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Bayar hutang supplier"
      subtitle={`${payable.supplierName ?? "Supplier"} · sisa ${formatRupiah(payable.remaining)}`}
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan pembayaran" />}
    >
      <Field label="Nominal">
        <input
          value={amount === 0 ? "" : String(amount)}
          onChange={(e) => setAmount(parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)}
          inputMode="numeric"
          autoFocus
          aria-label="Nominal bayar"
          className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-lg font-semibold tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
        />
      </Field>
      <p className="mb-3 mt-1 text-xs text-ink-muted">{formatRupiah(amount)}</p>
      <Field label="Metode">
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value as PayMethod)}
          className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </Field>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}

function PayableDetailDialog({
  payable,
  onClose,
  onPay,
}: {
  payable: PayableRow;
  onClose: () => void;
  onPay: (p: PayableRow) => void;
}) {
  const [payments, setPayments] = useState<PayablePaymentRow[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.listPayablePayments(payable.id))
      .then((d) => {
        if (alive) setPayments(d);
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : "Gagal memuat");
      });
    return () => {
      alive = false;
    };
  }, [payable.id]);

  return (
    <Modal
      title={payable.supplierName ?? "Hutang supplier"}
      subtitle={payable.purchaseNumber ?? undefined}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-line bg-card px-2 py-3">
            <p className="text-xs text-ink-muted">Pokok</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">{formatRupiah(payable.amount)}</p>
          </div>
          <div className="rounded-xl border border-line bg-card px-2 py-3">
            <p className="text-xs text-ink-muted">Terbayar</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">{formatRupiah(payable.paidAmount)}</p>
          </div>
          <div className="rounded-xl border border-line bg-card px-2 py-3">
            <p className="text-xs text-ink-muted">Sisa</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatRupiah(payable.remaining)}
            </p>
          </div>
        </div>

        {payable.dueDate && (
          <p className="text-sm text-ink-muted">
            Jatuh tempo: <b className="text-ink">{fmtDueDate(payable.dueDate)}</b>
          </p>
        )}

        <div>
          <p className="mb-1.5 text-xs font-semibold text-ink-muted">Riwayat pembayaran</p>
          {err ? (
            <ErrorState message={err} />
          ) : payments.length === 0 ? (
            <p className="rounded-xl border border-line bg-card px-4 py-4 text-center text-sm text-ink-faint">
              Belum ada pembayaran.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block text-xs text-ink-muted tabular-nums">{fmtDateTime(p.at)}</span>
                    <span className="block text-xs text-ink-faint">
                      {METHOD_LABEL[p.method]}
                      {p.userName ? ` · ${p.userName}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatRupiah(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {payable.status === "OPEN" && (
          <button
            onClick={() => onPay(payable)}
            className="w-full rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            Bayar sekarang
          </button>
        )}
      </div>
    </Modal>
  );
}
