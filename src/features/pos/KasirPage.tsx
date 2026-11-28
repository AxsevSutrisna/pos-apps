import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { calcTotals, type CartLine } from "@/lib/cart";
import { formatRupiah } from "@/lib/format";
import { formatReceiptText, type ReceiptData } from "@/lib/receipt";
import { printReceipt } from "@/lib/print";
import { getRepo, type PaymentInput } from "@/db/repo";
import { useAsyncData } from "@/lib/useAsyncData";
import { useAuth } from "@/auth/AuthContext";

type PayMethod = PaymentInput["method"];
const DENOMS = [2000, 5000, 10000, 20000, 50000, 100000];

export function KasirPage() {
  const { user } = useAuth();
  const { data: store } = useAsyncData(() => getRepo().then((r) => r.getStore()));
  const { data: printer } = useAsyncData(() =>
    getRepo().then((r) => r.getPrinterConfig()),
  );
  const [lines, setLines] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [paid, setPaid] = useState(0);
  const [method, setMethod] = useState<PayMethod>("CASH");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totals = useMemo(() => calcTotals(lines), [lines]);
  const change = Math.max(0, paid - totals.total);

  const focusScan = () => inputRef.current?.focus();
  useEffect(focusScan, [lines.length]);

  function addToCart(p: {
    id: string;
    name: string;
    sellPrice: number;
    taxRate: number;
  }) {
    setLines((prev) => {
      const i = prev.findIndex((l) => l.productId === p.id);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i], qty: next[i].qty + 1 };
        return next;
      }
      return [
        ...prev,
        { productId: p.id, name: p.name, price: p.sellPrice, qty: 1, taxRate: p.taxRate },
      ];
    });
  }

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    const code = query.trim();
    if (!code) return;
    setError(null);
    try {
      const repo = await getRepo();
      const product = await repo.findProductByCode(code);
      if (!product) setError(`Produk "${code}" tidak ditemukan`);
      else addToCart(product);
    } catch {
      setError("Gagal mencari produk");
    } finally {
      setQuery("");
      focusScan();
    }
  }

  function setQty(productId: string, qty: number) {
    setLines((prev) =>
      qty <= 0
        ? prev.filter((l) => l.productId !== productId)
        : prev.map((l) => (l.productId === productId ? { ...l, qty } : l)),
    );
  }

  function resetSale() {
    setLines([]);
    setPaid(0);
    setMethod("CASH");
  }

  async function handlePay() {
    setError(null);
    if (!lines.length) return;
    if (method === "CASH" && paid < totals.total) {
      setError("Uang dibayar kurang dari total");
      return;
    }
    const amount = method === "CASH" ? paid : totals.total;
    setBusy(true);
    try {
      const repo = await getRepo();
      const sale = await repo.createSale({
        items: lines,
        payments: [{ method, amount }],
        cashierId: user?.id,
      });

      // Susun pratinjau struk (cetak ke printer fisik aktif di shell Tauri).
      const data: ReceiptData = {
        store: store ?? { name: "Toko" },
        number: sale.number,
        at: new Date(sale.at),
        items: sale.items,
        subtotal: sale.subtotal,
        discount: sale.discount,
        tax: sale.tax,
        total: sale.total,
        payments: sale.paymentList,
        paid: sale.paid,
        change: sale.change,
      };
      setReceipt(formatReceiptText(data));
      setPrintNote(null);
      if (printer) {
        try {
          await printReceipt(data, printer);
          setPrintNote("Struk tercetak.");
        } catch (err) {
          setPrintNote(
            err instanceof Error ? err.message : "Gagal mencetak struk.",
          );
        }
      }
      resetSale();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan transaksi");
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
        <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
          ← Beranda
        </Link>
        <h1 className="text-base font-bold">Kasir</h1>
        <span className="ml-auto text-sm text-slate-400">
          {store?.name}
          {user ? ` · ${user.name}` : ""}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* KIRI: scan + keranjang */}
        <section className="flex min-w-0 flex-1 flex-col p-4">
          <form onSubmit={handleScan} className="flex gap-2">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan barcode / ketik nama produk, lalu Enter"
              autoFocus
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white hover:bg-teal-600"
            >
              Tambah
            </button>
          </form>

          <div className="mt-4 min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {lines.length === 0 ? (
              <p className="p-8 text-center text-slate-400">
                Keranjang kosong. Scan barang untuk memulai.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {lines.map((l) => (
                  <li key={l.productId} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{l.name}</p>
                      <p className="text-sm text-slate-500 tabular-nums">
                        {formatRupiah(l.price)} / unit
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setQty(l.productId, l.qty - 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg dark:border-slate-700"
                        aria-label="Kurangi"
                      >
                        −
                      </button>
                      <input
                        value={l.qty}
                        onChange={(e) => setQty(l.productId, parseInt(e.target.value) || 0)}
                        inputMode="numeric"
                        className="h-9 w-12 rounded-lg border border-slate-300 text-center tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        onClick={() => setQty(l.productId, l.qty + 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg dark:border-slate-700"
                        aria-label="Tambah"
                      >
                        +
                      </button>
                    </div>
                    <p className="w-28 text-right font-semibold tabular-nums">
                      {formatRupiah(l.price * l.qty)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* KANAN: ringkasan + pembayaran */}
        <aside className="flex w-full flex-col gap-3 border-t border-slate-200 bg-white p-4 md:w-96 md:border-l md:border-t-0 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-1 tabular-nums">
            <Row label="Subtotal" value={formatRupiah(totals.subtotal)} />
            {totals.discount > 0 && (
              <Row label="Diskon" value={`-${formatRupiah(totals.discount)}`} />
            )}
            {totals.tax > 0 && <Row label="Pajak" value={formatRupiah(totals.tax)} />}
            <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 dark:border-slate-700">
              <span className="text-lg font-semibold">Total</span>
              <span className="text-2xl font-bold text-teal-700 dark:text-teal-400">
                {formatRupiah(totals.total)}
              </span>
            </div>
          </div>

          <div className="flex gap-2">
            {(["CASH", "QRIS", "CARD"] as PayMethod[]).map((m) => (
              <button
                key={m}
                onClick={() => setMethod(m)}
                className={`flex-1 rounded-lg border py-2 text-sm font-semibold ${
                  method === m
                    ? "border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200"
                    : "border-slate-300 dark:border-slate-700"
                }`}
              >
                {m === "CASH" ? "Tunai" : m}
              </button>
            ))}
          </div>

          {method === "CASH" && (
            <>
              <input
                value={paid || ""}
                onChange={(e) => setPaid(parseInt(e.target.value) || 0)}
                inputMode="numeric"
                placeholder="Uang dibayar"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-right text-lg tabular-nums outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => setPaid(totals.total)}
                  className="rounded-lg bg-slate-200 py-2 text-sm font-medium dark:bg-slate-800"
                >
                  Uang pas
                </button>
                {DENOMS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setPaid((p) => p + d)}
                    className="rounded-lg bg-slate-200 py-2 text-sm tabular-nums dark:bg-slate-800"
                  >
                    +{d / 1000}rb
                  </button>
                ))}
              </div>
              <Row label="Kembali" value={formatRupiah(change)} strong />
            </>
          )}

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
              {error}
            </p>
          )}

          <button
            onClick={handlePay}
            disabled={busy || lines.length === 0}
            className="mt-auto rounded-xl bg-teal-700 py-4 text-lg font-bold text-white hover:bg-teal-600 disabled:opacity-40"
          >
            {busy ? "Memproses…" : "Bayar & Cetak Struk"}
          </button>
        </aside>
      </div>

      {receipt && (
        <ReceiptModal
          text={receipt}
          note={printNote}
          onClose={() => {
            setReceipt(null);
            setPrintNote(null);
          }}
        />
      )}
    </div>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between">
      <span className={strong ? "font-semibold" : "text-slate-500"}>{label}</span>
      <span className={strong ? "text-lg font-bold" : ""}>{value}</span>
    </div>
  );
}

function ReceiptModal({
  text,
  note,
  onClose,
}: {
  text: string;
  note?: string | null;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center overflow-auto bg-black/40 p-4 pt-[6vh]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-1 text-lg font-bold">Transaksi tersimpan ✓</h2>
        <p className="mb-3 text-xs text-slate-500">
          {note ??
            "Pratinjau struk. Konfigurasikan printer di Pengaturan agar struk tercetak otomatis."}
        </p>
        <pre className="max-h-[50vh] overflow-auto rounded-lg bg-slate-100 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-950 dark:text-slate-200">
          {text}
        </pre>
        <button
          onClick={onClose}
          className="mt-4 w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-600"
        >
          Selesai
        </button>
      </div>
    </div>
  );
}
