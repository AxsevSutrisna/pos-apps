import { useEffect, useMemo, useRef, useState } from "react";
import { formatRupiah } from "@/domain/format";
import type { PayMethod } from "@/domain/types";

export interface Tender {
  method: PayMethod;
  amount: number;
}

export interface SaleResult {
  change: number;
  paid: number;
  outstanding: number; // sisa jadi piutang (0 bila lunas)
  payments: Tender[];
  receiptText: string;
  printNote: string | null;
}

// Pecahan uang umum untuk mengisi cepat tender tunai.
const QUICK_CASH = [5000, 10000, 20000, 50000, 100000];

const METHODS: { key: PayMethod; label: string }[] = [
  { key: "CASH", label: "Tunai" },
  { key: "QRIS", label: "QRIS" },
  { key: "CARD", label: "Kartu" },
];

const METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

export function PaymentDialog({
  total,
  busy,
  error,
  result,
  customerName,
  onPay,
  onClose,
  onNewTransaction,
  onReprint,
}: {
  total: number;
  busy: boolean;
  error: string | null;
  result: SaleResult | null;
  customerName?: string | null;
  onPay: (payments: Tender[]) => void;
  onClose: () => void;
  onNewTransaction: () => void;
  onReprint?: () => void;
}) {
  // Default: satu tender tunai sebesar total (jalur cepat kasir).
  const [tenders, setTenders] = useState<Tender[]>([{ method: "CASH", amount: total }]);
  const dialogRef = useRef<HTMLDivElement>(null);

  const sumTenders = tenders.reduce((s, t) => s + (t.amount || 0), 0);
  const remaining = Math.max(0, total - sumTenders);
  const change = Math.max(0, sumTenders - total);
  const hasCustomer = !!customerName;
  // Boleh bayar bila lunas/lebih, atau sisa dijadikan piutang (ada pelanggan).
  const canConfirm = remaining <= 0 || hasCustomer;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.contains(previouslyFocused)) dialog.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (result) onNewTransaction();
        else if (!busy) onClose();
        return;
      }
      if (e.key === "Enter" && !result && !busy && canConfirm) {
        e.preventDefault();
        onPay(tenders.filter((t) => t.amount > 0));
        return;
      }
      if (e.key === "Tab") {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const items = focusablesIn(dialog);
        if (items.length === 0) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || !dialog.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, busy, canConfirm, tenders, onPay, onClose, onNewTransaction]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
      onClick={() => (result ? onNewTransaction() : !busy && onClose())}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-card shadow-pop outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={result ? "Pembayaran berhasil" : "Pembayaran"}
      >
        {result ? (
          <SuccessView result={result} onNewTransaction={onNewTransaction} onReprint={onReprint} />
        ) : (
          <PayView
            total={total}
            tenders={tenders}
            setTenders={setTenders}
            remaining={remaining}
            change={change}
            canConfirm={canConfirm}
            hasCustomer={hasCustomer}
            customerName={customerName ?? null}
            busy={busy}
            error={error}
            onClose={onClose}
            onPay={() => onPay(tenders.filter((t) => t.amount > 0))}
          />
        )}
      </div>
    </div>
  );
}

function PayView({
  total,
  tenders,
  setTenders,
  remaining,
  change,
  canConfirm,
  hasCustomer,
  customerName,
  busy,
  error,
  onClose,
  onPay,
}: {
  total: number;
  tenders: Tender[];
  setTenders: React.Dispatch<React.SetStateAction<Tender[]>>;
  remaining: number;
  change: number;
  canConfirm: boolean;
  hasCustomer: boolean;
  customerName: string | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPay: () => void;
}) {
  const firstCashIndex = tenders.findIndex((t) => t.method === "CASH");

  const setAmount = (i: number, amount: number) =>
    setTenders((prev) => prev.map((t, idx) => (idx === i ? { ...t, amount } : t)));
  const removeTender = (i: number) => setTenders((prev) => prev.filter((_, idx) => idx !== i));
  const addTender = (method: PayMethod) =>
    setTenders((prev) => [...prev, { method, amount: remaining }]);
  const setFirstCash = (v: number) => {
    if (firstCashIndex >= 0) setAmount(firstCashIndex, v);
    else setTenders((prev) => [...prev, { method: "CASH", amount: v }]);
  };

  const cashChips = useMemo(() => QUICK_CASH.filter((d) => d >= total).slice(0, 3), [total]);

  return (
    <>
      <header className="flex items-center justify-between border-b border-line px-6 py-4">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">Pembayaran</h2>
          {customerName && (
            <p className="truncate text-xs text-ink-muted">Pelanggan: {customerName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Tutup"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-faint transition hover:bg-subtle hover:text-ink disabled:opacity-40"
        >
          <CloseIcon />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        <div className="mb-4 flex items-baseline justify-between">
          <span className="text-sm text-ink-muted">Total tagihan</span>
          <span className="text-2xl font-bold tabular-nums">{formatRupiah(total)}</span>
        </div>

        {/* Daftar pembayaran */}
        <div className="space-y-2">
          {tenders.map((t, i) => (
            <div key={i} className="flex items-center gap-2 rounded-xl border border-line p-2">
              <span className="w-14 shrink-0 text-center text-xs font-semibold text-ink-muted">
                {METHOD_LABEL[t.method]}
              </span>
              <input
                value={t.amount === 0 ? "" : String(t.amount)}
                onChange={(e) =>
                  setAmount(i, parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)
                }
                inputMode="numeric"
                aria-label={`Nominal ${METHOD_LABEL[t.method]}`}
                placeholder="0"
                className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-3 py-2 text-right text-base font-semibold tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
              <button
                type="button"
                onClick={() => removeTender(i)}
                aria-label="Hapus pembayaran"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>

        {/* Tambah metode pembayaran */}
        <div className="mt-2 flex flex-wrap gap-2">
          {METHODS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => addTender(m.key)}
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-brand-500 hover:text-brand-600"
            >
              + {m.label}
            </button>
          ))}
        </div>

        {/* Isi cepat tunai */}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFirstCash(total)}
            className="rounded-lg bg-brand-100 px-3 py-1.5 text-xs font-semibold text-brand-800 transition hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-200"
          >
            Uang pas
          </button>
          {cashChips.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setFirstCash(d)}
              className="rounded-lg bg-subtle px-3 py-1.5 text-xs font-medium tabular-nums transition hover:bg-line"
            >
              {formatRupiah(d)}
            </button>
          ))}
        </div>

        {/* Ringkasan */}
        <div className="mt-4 space-y-1 rounded-xl bg-app px-4 py-3 tabular-nums">
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-muted">Dibayar</span>
            <span className="font-semibold">{formatRupiah(total - remaining + change)}</span>
          </div>
          {change > 0 && (
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-ink-muted">Kembalian</span>
              <span className="font-semibold text-brand-600 dark:text-brand-400">
                {formatRupiah(change)}
              </span>
            </div>
          )}
          {remaining > 0 && (
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-ink-muted">Sisa</span>
              <span
                className={`font-semibold ${
                  hasCustomer ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatRupiah(remaining)}
              </span>
            </div>
          )}
        </div>

        {remaining > 0 &&
          (hasCustomer ? (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              Sisa {formatRupiah(remaining)} dicatat sebagai piutang {customerName}.
            </p>
          ) : (
            <p className="mt-2 text-xs text-ink-muted">
              Kurang {formatRupiah(remaining)}. Tambah pembayaran, atau pilih pelanggan dulu untuk
              mencatatnya sebagai kasbon.
            </p>
          ))}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </p>
        )}
      </div>

      <footer className="border-t border-line p-4">
        <button
          type="button"
          onClick={onPay}
          disabled={busy || !canConfirm}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 py-4 text-lg font-bold text-white shadow-brand transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? "Memproses…"
            : remaining > 0 && hasCustomer
              ? `Bayar · sisa ${formatRupiah(remaining)} piutang`
              : `Bayar · ${formatRupiah(total)}`}
        </button>
      </footer>
    </>
  );
}

function SuccessView({
  result,
  onNewTransaction,
  onReprint,
}: {
  result: SaleResult;
  onNewTransaction: () => void;
  onReprint?: () => void;
}) {
  return (
    <>
      <div className="flex flex-col items-center px-6 pt-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
          <CheckIcon />
        </div>
        <h2 className="mt-3 text-lg font-bold">
          {result.outstanding > 0 ? "Transaksi Tersimpan" : "Pembayaran Berhasil"}
        </h2>
        {result.change > 0 ? (
          <div className="mt-4 w-full rounded-2xl bg-app py-4">
            <p className="text-sm text-ink-muted">Kembalian</p>
            <p className="mt-1 text-4xl font-extrabold tabular-nums text-brand-600 dark:text-brand-400">
              {formatRupiah(result.change)}
            </p>
          </div>
        ) : result.outstanding > 0 ? (
          <div className="mt-4 w-full rounded-2xl bg-amber-50 py-4 dark:bg-amber-950/40">
            <p className="text-sm text-amber-700 dark:text-amber-300">Piutang</p>
            <p className="mt-1 text-3xl font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
              {formatRupiah(result.outstanding)}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            Dibayar {formatRupiah(result.paid)}
            {result.payments.length
              ? ` · ${result.payments.map((p) => METHOD_LABEL[p.method]).join(" + ")}`
              : ""}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        <details className="rounded-xl border border-line">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-ink-muted">
            Lihat struk
          </summary>
          <pre className="max-h-[32vh] overflow-auto border-t border-line bg-app p-3 font-mono text-xs leading-relaxed text-ink-muted">
            {result.receiptText}
          </pre>
        </details>
      </div>

      <footer className="space-y-2 border-t border-line p-4">
        {onReprint && (
          <button
            type="button"
            onClick={onReprint}
            className="w-full rounded-2xl border border-line py-3 text-sm font-semibold text-ink transition hover:bg-subtle"
          >
            Cetak Struk
          </button>
        )}
        <button
          type="button"
          onClick={onNewTransaction}
          autoFocus
          className="w-full rounded-2xl bg-brand-600 py-4 text-lg font-bold text-white shadow-brand transition hover:bg-brand-700"
        >
          Transaksi Baru
        </button>
      </footer>
    </>
  );
}

function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
