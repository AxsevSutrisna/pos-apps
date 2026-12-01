import { useEffect, useMemo, useRef, useState } from "react";
import { formatRupiah } from "@/domain/format";
import type { PayMethod } from "@/domain/types";

export interface SaleResult {
  change: number;
  method: PayMethod;
  paid: number;
  receiptText: string;
  printNote: string | null;
}

// Pecahan uang umum untuk tombol cepat (menghindari ketik nol berulang).
const QUICK_CASH = [5000, 10000, 20000, 50000, 100000];

const METHODS: { key: PayMethod; label: string }[] = [
  { key: "CASH", label: "Tunai" },
  { key: "QRIS", label: "QRIS" },
  { key: "CARD", label: "Kartu" },
];

export function PaymentDialog({
  total,
  busy,
  error,
  result,
  onPay,
  onClose,
  onNewTransaction,
  onReprint,
}: {
  total: number;
  busy: boolean;
  error: string | null;
  result: SaleResult | null;
  onPay: (method: PayMethod, paid: number) => void;
  onClose: () => void;
  onNewTransaction: () => void;
  onReprint?: () => void;
}) {
  const [method, setMethod] = useState<PayMethod>("CASH");
  const [paid, setPaid] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  const amount = method === "CASH" ? paid : total;
  const change = Math.max(0, amount - total);
  const enough = method !== "CASH" || paid >= total;

  // Pindahkan fokus ke dialog saat dibuka (PayView tak punya autoFocus);
  // kembalikan ke elemen pemicu saat ditutup.
  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.contains(previouslyFocused)) dialog.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  // Keyboard: Esc batal (atau transaksi baru saat sukses), Enter konfirmasi,
  // Tab dijebak di dalam dialog agar fokus tak lari ke konten latar.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (result) onNewTransaction();
        else if (!busy) onClose();
        return;
      }
      if (e.key === "Enter" && !result && !busy && enough) {
        e.preventDefault();
        onPay(method, amount);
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
  }, [result, busy, enough, method, amount, onPay, onClose, onNewTransaction]);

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
          <SuccessView
            result={result}
            onNewTransaction={onNewTransaction}
            onReprint={onReprint}
          />
        ) : (
          <PayView
            total={total}
            method={method}
            setMethod={setMethod}
            paid={paid}
            setPaid={setPaid}
            change={change}
            enough={enough}
            busy={busy}
            error={error}
            onClose={onClose}
            onPay={() => onPay(method, amount)}
          />
        )}
      </div>
    </div>
  );
}

function PayView({
  total,
  method,
  setMethod,
  paid,
  setPaid,
  change,
  enough,
  busy,
  error,
  onClose,
  onPay,
}: {
  total: number;
  method: PayMethod;
  setMethod: (m: PayMethod) => void;
  paid: number;
  setPaid: (updater: (p: number) => number) => void;
  change: number;
  enough: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPay: () => void;
}) {
  const set = (v: number) => setPaid(() => v);

  return (
    <>
      <header className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 className="text-lg font-bold">Pembayaran</h2>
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

        {/* Metode pembayaran */}
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMethod(m.key)}
              className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 text-sm font-semibold transition ${
                method === m.key
                  ? "border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200"
                  : "border-line text-ink-muted hover:bg-subtle"
              }`}
            >
              <MethodIcon method={m.key} />
              {m.label}
            </button>
          ))}
        </div>

        {method === "CASH" ? (
          <CashPanel paid={paid} change={change} setPaid={setPaid} set={set} total={total} />
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-app p-5 text-center text-sm text-ink-muted">
            {method === "QRIS" ? (
              <>
                <QrPlaceholder />
                <p className="mt-3">
                  Pelanggan memindai QRIS toko Anda, lalu tekan{" "}
                  <span className="font-semibold text-ink">Konfirmasi</span> setelah
                  pembayaran masuk.
                </p>
                <p className="mt-1 text-xs text-ink-faint">
                  Gambar hanya ilustrasi, bukan kode bayar.
                </p>
              </>
            ) : (
              <p>
                Proses pembayaran pada mesin EDC, lalu tekan{" "}
                <span className="font-semibold text-ink">Konfirmasi</span> setelah
                transaksi berhasil.
              </p>
            )}
          </div>
        )}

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
          disabled={busy || !enough}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 py-4 text-lg font-bold text-white shadow-brand transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? "Memproses…"
            : method === "CASH"
              ? `Bayar · ${formatRupiah(total)}`
              : "Konfirmasi Pembayaran"}
        </button>
      </footer>
    </>
  );
}

function CashPanel({
  paid,
  change,
  setPaid,
  set,
  total,
}: {
  paid: number;
  change: number;
  setPaid: (updater: (p: number) => number) => void;
  set: (v: number) => void;
  total: number;
}) {
  // Tombol cepat: hanya tampilkan pecahan >= total (agar relevan) + "Uang pas".
  const chips = useMemo(
    () => QUICK_CASH.filter((d) => d >= total).slice(0, 3),
    [total],
  );

  const pressDigit = (d: string) =>
    setPaid((p) => Math.min(p * 10 + Number(d), 1_000_000_000));
  const pressTriple = () => setPaid((p) => Math.min(p * 1000, 1_000_000_000));
  const backspace = () => setPaid((p) => Math.floor(p / 10));

  return (
    <div className="mt-4 space-y-3">
      <div className="rounded-xl bg-app px-4 py-3">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-ink-muted">Uang diterima</span>
          <span className="text-2xl font-bold tabular-nums">{formatRupiah(paid)}</span>
        </div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-sm text-ink-muted">Kembalian</span>
          <span
            className={`text-lg font-bold tabular-nums ${
              change > 0 ? "text-brand-600 dark:text-brand-400" : ""
            }`}
          >
            {formatRupiah(change)}
          </span>
        </div>
      </div>

      {/* Tombol nominal cepat */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => set(total)}
          className="rounded-lg bg-brand-100 py-2.5 text-sm font-semibold text-brand-800 transition hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-200"
        >
          Uang pas
        </button>
        {chips.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => set(d)}
            className="rounded-lg bg-subtle py-2.5 text-sm font-medium tabular-nums transition hover:bg-line"
          >
            {formatRupiah(d)}
          </button>
        ))}
      </div>

      {/* Numpad */}
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <NumKey key={d} onClick={() => pressDigit(d)}>
            {d}
          </NumKey>
        ))}
        <NumKey onClick={pressTriple}>000</NumKey>
        <NumKey onClick={() => pressDigit("0")}>0</NumKey>
        <NumKey onClick={backspace} aria-label="Hapus">
          ⌫
        </NumKey>
      </div>
      <button
        type="button"
        onClick={() => set(0)}
        className="flex min-h-[44px] w-full items-center justify-center rounded-lg py-1.5 text-xs font-medium text-ink-faint transition hover:text-ink"
      >
        Reset nominal
      </button>
    </div>
  );
}

function NumKey({
  children,
  onClick,
  "aria-label": ariaLabel,
}: {
  children: React.ReactNode;
  onClick: () => void;
  "aria-label"?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="rounded-xl bg-subtle py-3 text-xl font-semibold tabular-nums transition hover:bg-line active:scale-95"
    >
      {children}
    </button>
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
        <h2 className="mt-3 text-lg font-bold">Pembayaran Berhasil</h2>
        {result.method === "CASH" ? (
          <div className="mt-4 w-full rounded-2xl bg-app py-4">
            <p className="text-sm text-ink-muted">Kembalian</p>
            <p className="mt-1 text-4xl font-extrabold tabular-nums text-brand-600 dark:text-brand-400">
              {formatRupiah(result.change)}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            Dibayar {formatRupiah(result.paid)} via {result.method}
          </p>
        )}
        {result.printNote && (
          <p className="mt-3 text-xs text-ink-faint">{result.printNote}</p>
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

/** Elemen fokusabel di dalam container (untuk jebakan fokus dialog). */
function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);
}

// ---- Ikon ----

function MethodIcon({ method }: { method: PayMethod }) {
  if (method === "CASH") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <circle cx="12" cy="12" r="2.5" />
      </svg>
    );
  }
  if (method === "QRIS") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <path d="M14 14h3v3M21 14v7M17 21h4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function QrPlaceholder() {
  return (
    <svg viewBox="0 0 24 24" width="72" height="72" className="mx-auto text-ink-faint" fill="currentColor" aria-hidden="true">
      <path d="M3 3h8v8H3V3Zm2 2v4h4V5H5Zm8-2h8v8h-8V3Zm2 2v4h4V5h-4ZM3 13h8v8H3v-8Zm2 2v4h4v-4H5Zm10-2h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-2 2h2v2h-2v-2Z" />
    </svg>
  );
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
