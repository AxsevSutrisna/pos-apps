import { useEffect, useMemo, useRef, useState } from "react";
import { calcTotals, type CartLine } from "@/domain/cart";
import { formatRupiah } from "@/domain/format";
import { formatReceiptText, type ReceiptData } from "@/domain/receipt";
import { printReceipt, printReceiptSystem } from "@/services/printing";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useAuth } from "@/app/auth";
import { resolveUnitPrice } from "@/domain/pricing";
import { DEFAULT_PRINT_PREFS, type PayMethod, type VariantRow } from "@/domain/types";
import { MinusIcon, PlusIcon } from "@/components";
import { ProductGrid } from "./ProductGrid";
import { PaymentDialog, type SaleResult } from "./PaymentDialog";

/** Nama tampilan baris keranjang: produk + varian (bila bukan "Default"). */
function cartLineName(v: VariantRow): string {
  return v.variantName && v.variantName !== "Default"
    ? `${v.productName} – ${v.variantName}`
    : v.productName;
}

/** Kunci baris keranjang = varian + satuan (pcs vs karton = baris berbeda). */
const lineKey = (variantId: string, unitName: string) => `${variantId}|${unitName}`;

export function KasirPage() {
  const { user } = useAuth();
  const { data: store } = useAsyncData(() => getRepo().then((r) => r.getStore()));
  const { data: printer } = useAsyncData(() =>
    getRepo().then((r) => r.getPrinterConfig()),
  );
  const {
    data: products,
    loading: productsLoading,
    reload: reloadProducts,
    error: productsError,
  } = useAsyncData(() => getRepo().then((r) => r.listCatalog()));
  const { data: groups } = useAsyncData(() => getRepo().then((r) => r.listCustomerGroups()));
  const { data: receiptCfg } = useAsyncData(() => getRepo().then((r) => r.getReceiptConfig()));
  const { data: printPrefs } = useAsyncData(() => getRepo().then((r) => r.getPrintPrefs()));

  const [lines, setLines] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string>("");

  // Pilih grup harga default begitu daftar grup termuat.
  useEffect(() => {
    if (!groupId && groups && groups.length)
      setGroupId(groups.find((g) => g.isDefault)?.id ?? groups[0].id);
  }, [groups, groupId]);

  // Indeks varian (dengan override harga) untuk resolusi harga & re-pricing.
  const variantIndex = useMemo(() => {
    const m = new Map<string, VariantRow>();
    for (const p of products ?? []) for (const v of p.variants) m.set(v.id, v);
    return m;
  }, [products]);

  // Modal pembayaran
  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [saleResult, setSaleResult] = useState<SaleResult | null>(null);
  const [lastReceiptData, setLastReceiptData] = useState<ReceiptData | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const totals = useMemo(() => calcTotals(lines), [lines]);
  const itemCount = useMemo(() => lines.reduce((s, l) => s + l.qty, 0), [lines]);

  const focusSearch = () => searchRef.current?.focus();

  function addToCart(v: VariantRow, unit: { name: string; factor: number }) {
    setScanError(null);
    const factor = unit.factor || 1;
    const baseName = cartLineName(v);
    const name = factor > 1 ? `${baseName} (${unit.name})` : baseName;
    const key = lineKey(v.id, unit.name);
    // Harga ikut tingkat harga terpilih (override grup) — pakai data katalog.
    const src = variantIndex.get(v.id) ?? v;
    const price = resolveUnitPrice(src, unit.name, factor, groupId);
    setLines((prev) => {
      const i = prev.findIndex((l) => lineKey(l.variantId, l.unitName) === key);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i], qty: next[i].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productId: v.productId,
          variantId: v.id,
          name,
          price,
          qty: 1,
          unitName: unit.name,
          unitFactor: factor,
          taxRate: v.taxRate,
        },
      ];
    });
  }

  // Enter pada kolom cari: coba cocokkan barcode/SKU persis → tambah; jika tidak,
  // dan hasil filter tinggal satu varian → tambah item itu. Selain itu biarkan grid memfilter.
  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = query.trim();
    if (!code) return;
    try {
      const repo = await getRepo();
      const variant = await repo.findVariantByCode(code);
      if (variant) {
        addToCart(variant, { name: variant.unit, factor: 1 });
        setQuery("");
        return;
      }
      const lc = code.toLowerCase();
      const matches: VariantRow[] = [];
      for (const p of products ?? []) {
        if (!p.isActive) continue;
        for (const v of p.variants) {
          if (!v.isActive) continue;
          if (
            v.sku?.toLowerCase() === lc ||
            v.barcode?.toLowerCase() === lc ||
            p.name.toLowerCase().includes(lc) ||
            v.variantName.toLowerCase().includes(lc)
          )
            matches.push(v);
        }
      }
      if (matches.length === 1) {
        const v = matches[0];
        addToCart(v, { name: v.unit, factor: 1 });
        setQuery("");
      } else if (matches.length === 0) {
        setScanError(`Produk "${code}" tidak ditemukan`);
      }
    } catch {
      setScanError("Gagal mencari produk");
    } finally {
      focusSearch();
    }
  }

  function setQty(key: string, qty: number) {
    setLines((prev) =>
      qty <= 0
        ? prev.filter((l) => lineKey(l.variantId, l.unitName) !== key)
        : prev.map((l) => (lineKey(l.variantId, l.unitName) === key ? { ...l, qty } : l)),
    );
  }

  function clearCart() {
    setLines([]);
    setScanError(null);
  }

  // Ganti tingkat harga → hitung ulang harga semua baris di keranjang.
  function changeGroup(gid: string) {
    setGroupId(gid);
    setLines((prev) =>
      prev.map((l) => {
        const src = variantIndex.get(l.variantId);
        if (!src) return l;
        return { ...l, price: resolveUnitPrice(src, l.unitName, l.unitFactor, gid) };
      }),
    );
  }

  function openPay() {
    if (!lines.length) return;
    setPayError(null);
    setSaleResult(null);
    setPayOpen(true);
  }

  // Cetak struk sesuai preferensi (metode thermal/sistem/tanpa). Kembalikan catatan hasil.
  async function printByPrefs(data: ReceiptData): Promise<string | null> {
    const prefs = printPrefs ?? DEFAULT_PRINT_PREFS;
    const cfg = receiptCfg ?? undefined;
    if (prefs.method === "none") return null;
    if (prefs.method === "system") {
      printReceiptSystem(formatReceiptText(data, cfg));
      return "Dialog cetak dibuka.";
    }
    if (!printer) return "Printer thermal belum diatur (Pengaturan).";
    try {
      await printReceipt(data, printer, cfg, prefs.copies);
      return "Struk tercetak.";
    } catch (err) {
      return err instanceof Error ? err.message : "Gagal mencetak struk.";
    }
  }

  async function handlePay(method: PayMethod, paid: number) {
    setPayError(null);
    if (!lines.length) return;
    if (method === "CASH" && paid < totals.total) {
      setPayError("Uang diterima kurang dari total");
      return;
    }
    const amount = method === "CASH" ? paid : totals.total;
    setPayBusy(true);
    try {
      const repo = await getRepo();
      const sale = await repo.createSale({
        items: lines,
        payments: [{ method, amount }],
        cashierId: user?.id,
      });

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

      setLastReceiptData(data);
      const prefs = printPrefs ?? DEFAULT_PRINT_PREFS;
      const printNote = prefs.autoPrint ? await printByPrefs(data) : null;

      setSaleResult({
        change: sale.change,
        method,
        paid: sale.paid,
        receiptText: formatReceiptText(data, receiptCfg ?? undefined),
        printNote,
      });
      reloadProducts(); // perbarui badge stok
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Gagal menyimpan transaksi");
    } finally {
      setPayBusy(false);
    }
  }

  function newTransaction() {
    setPayOpen(false);
    setSaleResult(null);
    setPayError(null);
    clearCart();
    focusSearch();
  }

  // Pintasan keyboard: F2 buka pembayaran.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F2") {
        e.preventDefault();
        if (!payOpen && lines.length) openPay();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payOpen, lines.length]);

  return (
    <div className="flex h-full flex-col bg-app text-ink">
      <Header printerReady={!!printer} />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* KIRI (±65%): pencarian + katalog produk */}
        <section className="flex min-w-0 flex-1 flex-col p-4">
          <form onSubmit={handleSearchSubmit} className="relative shrink-0">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-ink-faint">
              <SearchIcon />
            </span>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setScanError(null);
              }}
              placeholder="Scan barcode atau cari nama / SKU produk…"
              autoFocus
              autoComplete="off"
              className="w-full rounded-xl border border-line bg-subtle py-3 pl-11 pr-4 text-base text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
            />
          </form>
          {scanError && (
            <p role="alert" className="mt-2 shrink-0 text-sm font-medium text-red-600 dark:text-red-400">
              {scanError}
            </p>
          )}

          <div className="mt-4 flex min-h-0 flex-1 flex-col">
            <ProductGrid
              products={products ?? []}
              loading={productsLoading}
              error={productsError}
              onRetry={reloadProducts}
              query={query}
              groupId={groupId}
              onAdd={addToCart}
            />
          </div>
        </section>

        {/* KANAN (±35%): keranjang + checkout */}
        <aside className="flex w-full shrink-0 flex-col border-t border-line bg-panel lg:w-[380px] lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-2 font-bold">
              <CartIcon />
              Keranjang
              {itemCount > 0 && (
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                  {itemCount}
                </span>
              )}
            </h2>
            {lines.length > 0 && (
              <button
                onClick={clearCart}
                className="text-sm font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
              >
                Kosongkan
              </button>
            )}
          </div>

          {groups && groups.length > 1 && (
            <div className="flex items-center gap-2 border-b border-line px-4 py-2">
              <span className="text-xs font-medium text-ink-muted">Tingkat harga</span>
              <select
                value={groupId}
                onChange={(e) => changeGroup(e.target.value)}
                aria-label="Tingkat harga"
                className="flex-1 rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-auto">
            {lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center text-ink-faint">
                <CartIcon large />
                <p className="mt-3 text-sm">Keranjang kosong.</p>
                <p className="text-xs">Ketuk produk atau scan barcode untuk menambah.</p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {lines.map((l) => {
                  const key = lineKey(l.variantId, l.unitName);
                  return (
                  <li key={key} className="flex items-center gap-2 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.name}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {formatRupiah(l.price)} × {l.qty} ={" "}
                        <span className="font-semibold text-ink">
                          {formatRupiah(l.price * l.qty)}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <QtyBtn onClick={() => setQty(key, l.qty - 1)} label="Kurangi">
                        <MinusIcon className="h-5 w-5" />
                      </QtyBtn>
                      <QtyInput
                        qty={l.qty}
                        onChange={(n) => setQty(key, n)}
                        label={`Jumlah ${l.name}`}
                      />
                      <QtyBtn onClick={() => setQty(key, l.qty + 1)} label="Tambah">
                        <PlusIcon className="h-5 w-5" />
                      </QtyBtn>
                    </div>
                    <button
                      onClick={() => setQty(key, 0)}
                      aria-label={`Hapus ${l.name}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    >
                      <TrashIcon />
                    </button>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Ringkasan + CTA (selalu terlihat, tanpa scroll) */}
          <div className="shrink-0 border-t border-line p-4">
            <div className="space-y-1 tabular-nums">
              <Row label="Subtotal" value={formatRupiah(totals.subtotal)} />
              {totals.discount > 0 && (
                <Row label="Diskon" value={`-${formatRupiah(totals.discount)}`} />
              )}
              {totals.tax > 0 && <Row label="Pajak" value={formatRupiah(totals.tax)} />}
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-base font-semibold">Total</span>
                <span className="text-2xl font-extrabold text-brand-600 dark:text-brand-400">
                  {formatRupiah(totals.total)}
                </span>
              </div>
            </div>
            <button
              onClick={openPay}
              disabled={lines.length === 0}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 py-4 text-lg font-bold text-white shadow-brand transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {lines.length === 0 ? "Bayar" : `Bayar · ${formatRupiah(totals.total)}`}
              <kbd className="hidden rounded bg-white/20 px-1.5 py-0.5 text-xs font-semibold sm:inline">
                F2
              </kbd>
            </button>
          </div>
        </aside>
      </div>

      {payOpen && (
        <PaymentDialog
          total={totals.total}
          busy={payBusy}
          error={payError}
          result={saleResult}
          onPay={handlePay}
          onClose={() => setPayOpen(false)}
          onNewTransaction={newTransaction}
          onReprint={
            (printPrefs?.method ?? "thermal") !== "none"
              ? () => {
                  if (lastReceiptData) printByPrefs(lastReceiptData);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function Header({ printerReady }: { printerReady: boolean }) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2.5">
      <h1 className="text-base font-bold">Kasir</h1>

      <div className="ml-auto flex items-center gap-4 text-sm">
        <span className="flex items-center gap-1.5 text-ink-muted">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              printerReady ? "bg-emerald-500" : "bg-ink-faint"
            }`}
            aria-hidden="true"
          />
          Printer {printerReady ? "siap" : "belum diatur"}
        </span>
        <span className="hidden tabular-nums text-ink-faint sm:inline">
          {clock.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
    </header>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between text-sm">
      <span className="text-ink-muted">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function QtyBtn({
  children,
  onClick,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line text-ink-muted transition hover:bg-subtle hover:text-ink"
    >
      {children}
    </button>
  );
}

/** Input jumlah keranjang: mengosongkan field tidak menghapus baris (hapus
 * hanya lewat tombol kurang/hapus). Hanya menyimpan nilai ≥ 1 ke keranjang. */
function QtyInput({
  qty,
  onChange,
  label,
}: {
  qty: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const [text, setText] = useState(String(qty));
  useEffect(() => {
    setText(String(qty));
  }, [qty]);
  return (
    <input
      value={text}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d]/g, "");
        setText(raw);
        const n = parseInt(raw, 10);
        if (raw !== "" && n >= 1) onChange(n);
      }}
      onBlur={() => {
        if (text === "" || parseInt(text, 10) < 1) setText(String(qty));
      }}
      inputMode="numeric"
      aria-label={label}
      className="h-11 w-12 rounded-lg border border-line bg-subtle text-center text-sm tabular-nums text-ink outline-none focus:border-brand-500 focus:bg-card"
    />
  );
}

// ---- Ikon ----

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function CartIcon({ large }: { large?: boolean }) {
  const s = large ? 40 : 18;
  return (
    <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={large ? "text-ink-faint" : ""}>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}
