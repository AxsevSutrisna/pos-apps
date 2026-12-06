import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { calcTotals, lineTotal, type CartLine } from "@/domain/cart";
import { applyVoucher, bestAutoPromo, type Promo } from "@/domain/promo";
import { formatRupiah } from "@/domain/format";
import { formatReceiptText, type ReceiptData } from "@/domain/receipt";
import { printReceiptWithPrefs } from "@/services/printing";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useAuth } from "@/app/auth";
import { resolveUnitPrice } from "@/domain/pricing";
import {
  DEFAULT_PRINT_PREFS,
  type CustomerRow,
  type HeldSaleRow,
  type VariantRow,
} from "@/domain/types";
import { Field, Input, MinusIcon, Modal, ModalFooter, PlusIcon } from "@/components";
import { ProductGrid } from "./ProductGrid";
import { PaymentDialog, type SaleResult, type Tender } from "./PaymentDialog";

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
  const navigate = useNavigate();
  // Gudang aktif disimpan per-perangkat ("" = semua gudang / default global).
  const [warehouseId, setWarehouseId] = useState<string>(() => {
    try {
      return localStorage.getItem("pos.warehouseId") || "";
    } catch {
      return "";
    }
  });
  const { data: store } = useAsyncData(() => getRepo().then((r) => r.getStore()));
  const { data: printer } = useAsyncData(() =>
    getRepo().then((r) => r.getPrinterConfig()),
  );
  const { data: warehouses } = useAsyncData(() => getRepo().then((r) => r.listWarehouses()));
  const {
    data: products,
    loading: productsLoading,
    reload: reloadProducts,
    error: productsError,
  } = useAsyncData(() => getRepo().then((r) => r.listCatalog(warehouseId || undefined)));
  const { data: groups } = useAsyncData(() => getRepo().then((r) => r.listCustomerGroups()));
  const { data: receiptCfg } = useAsyncData(() => getRepo().then((r) => r.getReceiptConfig()));
  const { data: printPrefs } = useAsyncData(() => getRepo().then((r) => r.getPrintPrefs()));
  const { data: taxPrefs } = useAsyncData(() => getRepo().then((r) => r.getTaxPrefs()));
  const { data: shiftState, loading: shiftLoading } = useAsyncData(async () => {
    const r = await getRepo();
    const [prefs, active] = await Promise.all([r.getShiftPrefs(), r.getActiveCashSession()]);
    return { prefs, active };
  });
  const { data: held, reload: reloadHeld } = useAsyncData(() =>
    getRepo().then((r) => r.listHeldSales()),
  );
  const { data: promos } = useAsyncData(() =>
    getRepo().then((r) => r.listPromos({ activeOnly: true })),
  );

  const [lines, setLines] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string>("");
  const [discountKey, setDiscountKey] = useState<string | null>(null);
  const [rawOrderDiscount, setRawOrderDiscount] = useState(0);
  const [orderDiscountOpen, setOrderDiscountOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [heldListOpen, setHeldListOpen] = useState(false);
  const [heldBusy, setHeldBusy] = useState(false);
  const [customer, setCustomer] = useState<CustomerRow | null>(null);
  const [customerPickOpen, setCustomerPickOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Voucher yang diterapkan (promo bertipe kode). Dihitung ulang reaktif terhadap keranjang.
  const [voucherPromo, setVoucherPromo] = useState<Promo | null>(null);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherError, setVoucherError] = useState<string | null>(null);

  // Pilih grup harga default begitu daftar grup termuat.
  useEffect(() => {
    if (!groupId && groups && groups.length)
      setGroupId(groups.find((g) => g.isDefault)?.id ?? groups[0].id);
  }, [groups, groupId]);

  // Bila gudang tersimpan sudah tak ada lagi, kembali ke "semua gudang".
  useEffect(() => {
    if (warehouseId && warehouses && !warehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId("");
      try {
        localStorage.removeItem("pos.warehouseId");
      } catch {
        /* abaikan */
      }
      reloadProducts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouses]);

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
  const shiftBlocked =
    !shiftLoading && !!shiftState?.prefs.requireOpenShift && !shiftState?.active;
  const netAfterLineDiscounts = useMemo(
    () => lines.reduce((s, l) => s + lineTotal(l), 0),
    [lines],
  );
  // Diskon nota manual (dari editor), dipisah dari promo/voucher untuk tampilan.
  const manualOrderDiscountRp = Math.min(rawOrderDiscount, netAfterLineDiscounts);
  // Baris ringkas untuk evaluasi promo item-level (BXGY).
  const promoLines = useMemo(
    () => lines.map((l) => ({ variantId: l.variantId, price: l.price, qty: l.qty })),
    [lines],
  );
  // Promo otomatis terbaik atas nilai belanja setelah diskon baris.
  const autoPromo = useMemo(
    () => bestAutoPromo(promos ?? [], netAfterLineDiscounts, new Date(), promoLines),
    [promos, netAfterLineDiscounts, promoLines],
  );
  // Voucher: dihitung ulang reaktif; otomatis gugur bila syarat tak lagi terpenuhi.
  const voucherResult = useMemo(
    () =>
      voucherPromo
        ? applyVoucher(
            [voucherPromo],
            voucherPromo.code ?? "",
            netAfterLineDiscounts,
            new Date(),
            promoLines,
          )
        : null,
    [voucherPromo, netAfterLineDiscounts, promoLines],
  );
  const voucherDiscount = voucherResult?.ok ? voucherResult.discount : 0;
  const promoDiscountRp = (autoPromo?.discount ?? 0) + voucherDiscount;
  // Gabungan diskon nota (manual + promo + voucher), dibatasi nilai belanja.
  const orderDiscountRp = Math.min(
    manualOrderDiscountRp + promoDiscountRp,
    netAfterLineDiscounts,
  );
  const totals = useMemo(() => calcTotals(lines, orderDiscountRp), [lines, orderDiscountRp]);

  function applyVoucherCode() {
    setVoucherError(null);
    const res = applyVoucher(promos ?? [], voucherCode, netAfterLineDiscounts, new Date(), promoLines);
    if (!res.ok) {
      setVoucherError(res.error);
      return;
    }
    setVoucherPromo(res.promo);
    setVoucherCode("");
    setVoucherOpen(false);
  }
  function clearVoucher() {
    setVoucherPromo(null);
    setVoucherCode("");
    setVoucherError(null);
    setVoucherOpen(false);
  }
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
        const q = next[i].qty + 1;
        next[i] = {
          ...next[i],
          qty: q,
          price: resolveUnitPrice(src, unit.name, factor, groupId, q),
        };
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
      const variant = await repo.findVariantByCode(code, warehouseId || undefined);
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
        : prev.map((l) => {
            if (lineKey(l.variantId, l.unitName) !== key) return l;
            const src = variantIndex.get(l.variantId);
            const price = src
              ? resolveUnitPrice(src, l.unitName, l.unitFactor, groupId, qty)
              : l.price;
            return { ...l, qty, price };
          }),
    );
  }

  function clearCart() {
    setLines([]);
    setScanError(null);
    setDiscountKey(null);
    setRawOrderDiscount(0);
    setOrderDiscountOpen(false);
    clearVoucher();
  }

  // Terapkan diskon (Rupiah) pada satu baris keranjang; 0 menghapus diskon.
  function setLineDiscount(key: string, discount: number) {
    setLines((prev) =>
      prev.map((l) =>
        lineKey(l.variantId, l.unitName) === key
          ? { ...l, discount: discount > 0 ? discount : undefined }
          : l,
      ),
    );
    setDiscountKey(null);
  }

  // Tahan keranjang aktif (open bill) agar bisa dipanggil lagi nanti.
  async function holdCurrent(label: string) {
    if (!lines.length) return;
    setHeldBusy(true);
    try {
      const repo = await getRepo();
      await repo.holdSale({
        label: label || null,
        groupId,
        // Simpan hanya diskon nota manual; promo & voucher dihitung ulang saat dipanggil.
        orderDiscount: manualOrderDiscountRp,
        cashierId: user?.id,
        items: lines,
      });
      clearCart();
      setHoldOpen(false);
      reloadHeld();
      focusSearch();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Gagal menahan transaksi");
    } finally {
      setHeldBusy(false);
    }
  }

  // Panggil kembali transaksi tertahan → muat ke keranjang & hapus dari daftar.
  async function resumeHeld(id: string) {
    setHeldBusy(true);
    try {
      const repo = await getRepo();
      const data = await repo.getHeldSale(id);
      if (data) {
        setLines(data.lines);
        if (data.groupId) setGroupId(data.groupId);
        setRawOrderDiscount(data.orderDiscount ?? 0);
        setOrderDiscountOpen(false);
      }
      await repo.deleteHeldSale(id);
      reloadHeld();
      setHeldListOpen(false);
      focusSearch();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Gagal memanggil transaksi");
    } finally {
      setHeldBusy(false);
    }
  }

  async function removeHeld(id: string) {
    const repo = await getRepo();
    await repo.deleteHeldSale(id);
    reloadHeld();
  }

  // Ganti gudang aktif → muat ulang katalog (stok per gudang terpilih).
  function changeWarehouse(id: string) {
    setWarehouseId(id);
    try {
      if (id) localStorage.setItem("pos.warehouseId", id);
      else localStorage.removeItem("pos.warehouseId");
    } catch {
      /* abaikan */
    }
    reloadProducts();
  }

  // Ganti tingkat harga → hitung ulang harga semua baris di keranjang.
  function changeGroup(gid: string) {
    setGroupId(gid);
    setLines((prev) =>
      prev.map((l) => {
        const src = variantIndex.get(l.variantId);
        if (!src) return l;
        return { ...l, price: resolveUnitPrice(src, l.unitName, l.unitFactor, gid, l.qty) };
      }),
    );
  }

  function openPay() {
    if (!lines.length || shiftBlocked) return;
    setPayError(null);
    setSaleResult(null);
    setPayOpen(true);
  }

  // Cetak struk sesuai preferensi (metode thermal/sistem/tanpa). Kembalikan catatan hasil.
  async function printByPrefs(data: ReceiptData): Promise<string | null> {
    const res = await printReceiptWithPrefs(data, {
      printer: printer ?? null,
      receiptConfig: receiptCfg ?? undefined,
      printPrefs: printPrefs ?? undefined,
    });
    return res.note;
  }

  async function handlePay(payments: Tender[]) {
    setPayError(null);
    if (!lines.length) return;
    const paid = payments.reduce((s, p) => s + p.amount, 0);
    const outstanding = Math.max(0, totals.total - paid);
    if (outstanding > 0 && !customer) {
      setPayError("Pilih pelanggan untuk mencatat sisa sebagai piutang.");
      return;
    }
    setPayBusy(true);
    try {
      const repo = await getRepo();
      const sale = await repo.createSale({
        items: lines,
        orderDiscount: orderDiscountRp,
        payments,
        cashierId: user?.id,
        customerId: customer?.id ?? null,
        warehouseId: warehouseId || undefined,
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
        paid: sale.paid,
        outstanding: Math.max(0, sale.total - sale.paid),
        payments: sale.paymentList,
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
    setCustomer(null);
    focusSearch();
  }

  // Pintasan keyboard POS: F1 cari, F2 bayar, F4 tahan, F6 tertahan, F8 pelanggan, F9 diskon nota, Esc batal.
  useEffect(() => {
    const anyModalOpen =
      payOpen || holdOpen || heldListOpen || customerPickOpen || shortcutsOpen;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (anyModalOpen) return;
        if (discountKey !== null) {
          e.preventDefault();
          setDiscountKey(null);
          focusSearch();
          return;
        }
        if (orderDiscountOpen) {
          e.preventDefault();
          setOrderDiscountOpen(false);
          focusSearch();
          return;
        }
        if (query) {
          e.preventDefault();
          setQuery("");
          setScanError(null);
          focusSearch();
        }
        return;
      }
      if (anyModalOpen) return;
      switch (e.key) {
        case "F1":
          e.preventDefault();
          searchRef.current?.focus();
          searchRef.current?.select();
          break;
        case "F2":
          e.preventDefault();
          if (lines.length && !shiftBlocked) openPay();
          break;
        case "F4":
          e.preventDefault();
          if (lines.length) setHoldOpen(true);
          break;
        case "F6":
          e.preventDefault();
          setHeldListOpen(true);
          break;
        case "F8":
          e.preventDefault();
          setCustomerPickOpen(true);
          break;
        case "F9":
          e.preventDefault();
          if (lines.length) setOrderDiscountOpen(true);
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    payOpen,
    holdOpen,
    heldListOpen,
    customerPickOpen,
    shortcutsOpen,
    discountKey,
    orderDiscountOpen,
    query,
    lines.length,
    shiftBlocked,
  ]);

  return (
    <div className="flex h-full flex-col bg-app text-ink">
      <Header printerReady={!!printer} onOpenShortcuts={() => setShortcutsOpen(true)} />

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
              className="w-full rounded-xl border border-line bg-subtle py-3 pl-11 pr-12 text-base text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
            />
            <span className="pointer-events-none absolute inset-y-0 right-0 hidden items-center pr-3 sm:flex">
              <Kbd>F1</Kbd>
            </span>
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
            <div className="flex items-center gap-1">
              {(held?.length ?? 0) > 0 && (
                <button
                  onClick={() => setHeldListOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
                >
                  Tertahan · {held!.length}
                  <Kbd>F6</Kbd>
                </button>
              )}
              {lines.length > 0 && (
                <button
                  onClick={() => setHoldOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
                >
                  Tahan
                  <Kbd>F4</Kbd>
                </button>
              )}
              {lines.length > 0 && (
                <button
                  onClick={clearCart}
                  className="rounded-md px-2 py-1 text-sm font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 border-b border-line px-4 py-2">
            <span className="shrink-0 text-xs font-medium text-ink-muted">Pelanggan</span>
            {customer ? (
              <>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{customer.name}</span>
                <button
                  onClick={() => setCustomerPickOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-600 transition hover:underline dark:text-brand-400"
                >
                  Ganti
                  <Kbd>F8</Kbd>
                </button>
                <button
                  onClick={() => setCustomer(null)}
                  className="shrink-0 text-xs font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                >
                  Hapus
                </button>
              </>
            ) : (
              <button
                onClick={() => setCustomerPickOpen(true)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm text-ink-faint transition hover:text-brand-600 dark:hover:text-brand-400"
              >
                <span className="truncate">+ Pilih (untuk kasbon / riwayat)</span>
                <Kbd>F8</Kbd>
              </button>
            )}
          </div>

          {warehouses && warehouses.length > 1 && (
            <div className="flex items-center gap-2 border-b border-line px-4 py-2">
              <span className="text-xs font-medium text-ink-muted">Gudang</span>
              <select
                value={warehouseId}
                onChange={(e) => changeWarehouse(e.target.value)}
                aria-label="Gudang aktif"
                className="flex-1 rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              >
                <option value="">Semua gudang</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}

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
                  const gross = l.price * l.qty;
                  const disc = Math.min(l.discount ?? 0, gross);
                  const net = gross - disc;
                  return (
                  <li key={key} className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{l.name}</p>
                        <p className="text-xs text-ink-muted tabular-nums">
                          {formatRupiah(l.price)} × {l.qty} ={" "}
                          {disc > 0 ? (
                            <>
                              <span className="text-ink-faint line-through">
                                {formatRupiah(gross)}
                              </span>{" "}
                              <span className="font-semibold text-ink">{formatRupiah(net)}</span>
                            </>
                          ) : (
                            <span className="font-semibold text-ink">{formatRupiah(gross)}</span>
                          )}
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
                    </div>

                    <div className="mt-1.5">
                      {discountKey === key ? (
                        <InlineDiscountEditor
                          gross={gross}
                          current={l.discount ?? 0}
                          onApply={(v) => setLineDiscount(key, v)}
                          onCancel={() => setDiscountKey(null)}
                        />
                      ) : disc > 0 ? (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium tabular-nums text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Diskon −{formatRupiah(disc)}
                          </span>
                          <button
                            onClick={() => setDiscountKey(key)}
                            className="font-medium text-brand-600 transition hover:underline dark:text-brand-400"
                          >
                            Ubah
                          </button>
                          <button
                            onClick={() => setLineDiscount(key, 0)}
                            className="font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                          >
                            Hapus
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setDiscountKey(key)}
                          className="text-xs font-medium text-ink-faint transition hover:text-brand-600 dark:hover:text-brand-400"
                        >
                          + Diskon
                        </button>
                      )}
                    </div>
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
              {lines.length > 0 && (
                <div className="py-0.5">
                  {orderDiscountOpen ? (
                    <InlineDiscountEditor
                      gross={netAfterLineDiscounts}
                      current={manualOrderDiscountRp}
                      onApply={(v) => {
                        setRawOrderDiscount(v);
                        setOrderDiscountOpen(false);
                      }}
                      onCancel={() => setOrderDiscountOpen(false)}
                    />
                  ) : manualOrderDiscountRp > 0 ? (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-muted">Diskon nota</span>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium tabular-nums text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          −{formatRupiah(manualOrderDiscountRp)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOrderDiscountOpen(true)}
                          className="font-medium text-brand-600 transition hover:underline dark:text-brand-400"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => setRawOrderDiscount(0)}
                          className="font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setOrderDiscountOpen(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-faint transition hover:text-brand-600 dark:hover:text-brand-400"
                    >
                      + Diskon nota
                      <Kbd>F9</Kbd>
                    </button>
                  )}
                </div>
              )}
              {lines.length > 0 && autoPromo && (
                <div className="flex items-center justify-between py-0.5 text-xs">
                  <span className="truncate text-ink-muted">Promo: {autoPromo.promo.name}</span>
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium tabular-nums text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    −{formatRupiah(autoPromo.discount)}
                  </span>
                </div>
              )}
              {lines.length > 0 && (
                <div className="py-0.5">
                  {voucherOpen ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        value={voucherCode}
                        onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            applyVoucherCode();
                          }
                        }}
                        placeholder="Kode voucher"
                        autoFocus
                        className="h-8 flex-1 rounded-lg border border-line bg-subtle px-2 text-xs uppercase outline-none focus:border-brand-500 focus:bg-card"
                      />
                      <button
                        type="button"
                        onClick={applyVoucherCode}
                        className="h-8 shrink-0 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white transition hover:bg-brand-700"
                      >
                        Terapkan
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVoucherOpen(false);
                          setVoucherError(null);
                        }}
                        className="h-8 shrink-0 rounded-lg border border-line px-2 text-xs"
                      >
                        Batal
                      </button>
                    </div>
                  ) : voucherResult?.ok ? (
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate text-ink-muted">
                        Voucher {voucherPromo?.code}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium tabular-nums text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          −{formatRupiah(voucherDiscount)}
                        </span>
                        <button
                          type="button"
                          onClick={clearVoucher}
                          className="font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ) : voucherPromo ? (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-amber-600 dark:text-amber-400">
                        Voucher {voucherPromo.code} tidak berlaku
                      </span>
                      <button
                        type="button"
                        onClick={clearVoucher}
                        className="font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      >
                        Hapus
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setVoucherOpen(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-faint transition hover:text-brand-600 dark:hover:text-brand-400"
                    >
                      + Voucher
                    </button>
                  )}
                  {voucherError && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{voucherError}</p>
                  )}
                </div>
              )}
              {totals.discount > 0 && (
                <Row label="Diskon" value={`-${formatRupiah(totals.discount)}`} />
              )}
              {totals.tax > 0 && (
                <Row label={taxPrefs?.label || "Pajak"} value={formatRupiah(totals.tax)} />
              )}
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-base font-semibold">Total</span>
                <span className="text-2xl font-extrabold text-brand-600 dark:text-brand-400">
                  {formatRupiah(totals.total)}
                </span>
              </div>
            </div>
            {shiftBlocked && (
              <div
                role="alert"
                className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
              >
                <span>Wajib buka shift sebelum melakukan transaksi.</span>
                <button
                  type="button"
                  onClick={() => navigate("/shift")}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white transition hover:bg-amber-700"
                >
                  Buka Shift
                </button>
              </div>
            )}
            <button
              onClick={openPay}
              disabled={lines.length === 0 || shiftBlocked}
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
          customerName={customer?.name ?? null}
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

      {holdOpen && (
        <HoldDialog
          total={totals.total}
          itemCount={itemCount}
          busy={heldBusy}
          onHold={holdCurrent}
          onClose={() => setHoldOpen(false)}
        />
      )}

      {heldListOpen && (
        <HeldListDialog
          held={held ?? []}
          hasCart={lines.length > 0}
          busy={heldBusy}
          onResume={resumeHeld}
          onDelete={removeHeld}
          onClose={() => setHeldListOpen(false)}
        />
      )}

      {customerPickOpen && (
        <CustomerPickDialog
          onPick={(c) => {
            setCustomer(c);
            setCustomerPickOpen(false);
          }}
          onClose={() => setCustomerPickOpen(false)}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}

/** Pilih pelanggan (cari) atau tambah baru cepat — untuk kasbon & riwayat. */
function CustomerPickDialog({
  onPick,
  onClose,
}: {
  onPick: (c: CustomerRow) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const id = setTimeout(() => {
      getRepo()
        .then((r) => r.listCustomers(query))
        .then((d) => {
          if (alive) {
            setRows(d);
            setLoading(false);
          }
        })
        .catch(() => {
          if (alive) setLoading(false);
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [query]);

  async function addNew(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setErr("Nama wajib diisi");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      const id = await repo.createCustomer({ name, phone });
      const c = (await repo.listCustomers(name)).find((x) => x.id === id);
      if (c) onPick(c);
      else onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menambah pelanggan");
      setBusy(false);
    }
  }

  return (
    <Modal title="Pilih pelanggan" onClose={onClose} busy={busy}>
      {addOpen ? (
        <form onSubmit={addNew} className="space-y-3">
          <Field label="Nama *">
            <Input value={name} onChange={setName} autoFocus placeholder="Nama pelanggan" />
          </Field>
          <Field label="No. HP">
            <Input value={phone} onChange={setPhone} inputMode="numeric" placeholder="08…" />
          </Field>
          {err && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
              {err}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
            >
              Kembali
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              Simpan &amp; pilih
            </button>
          </div>
        </form>
      ) : (
        <>
          <Input value={query} onChange={setQuery} autoFocus placeholder="Cari nama / no. HP…" />
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="mt-2 text-sm font-medium text-brand-600 transition hover:underline dark:text-brand-400"
          >
            + Tambah pelanggan baru
          </button>
          <div className="mt-2 max-h-72 overflow-auto">
            {loading ? (
              <p className="py-4 text-center text-sm text-ink-faint">Memuat…</p>
            ) : rows.length === 0 ? (
              <p className="py-4 text-center text-sm text-ink-faint">Tidak ada pelanggan.</p>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onPick(c)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left transition hover:bg-subtle"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="block truncate text-xs text-ink-muted">
                          {c.phone ?? "—"}
                          {c.outstanding > 0 ? ` · piutang ${formatRupiah(c.outstanding)}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

/** Editor diskon inline (per baris atau nota): nilai dalam Rupiah atau persen. */
function InlineDiscountEditor({
  gross,
  current,
  onApply,
  onCancel,
}: {
  gross: number;
  current: number;
  onApply: (rp: number) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<"rp" | "pct">("rp");
  const [val, setVal] = useState(current ? String(current) : "");
  const n = parseInt(val.replace(/[^\d]/g, ""), 10) || 0;
  const rp = mode === "rp" ? n : Math.round((gross * Math.min(n, 100)) / 100);
  const clamped = Math.min(rp, gross);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="flex overflow-hidden rounded-md border border-line">
        <button
          type="button"
          onClick={() => setMode("rp")}
          className={`px-2 py-1 text-xs font-semibold transition ${
            mode === "rp" ? "bg-brand-600 text-white" : "text-ink-muted hover:bg-subtle"
          }`}
        >
          Rp
        </button>
        <button
          type="button"
          onClick={() => setMode("pct")}
          className={`px-2 py-1 text-xs font-semibold transition ${
            mode === "pct" ? "bg-brand-600 text-white" : "text-ink-muted hover:bg-subtle"
          }`}
        >
          %
        </button>
      </div>
      <input
        value={val}
        onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onApply(clamped);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        inputMode="numeric"
        autoFocus
        aria-label="Nilai diskon"
        placeholder={mode === "rp" ? "Rupiah" : "Persen"}
        className="h-8 w-24 rounded-md border border-line bg-subtle px-2 text-sm tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
      />
      {n > 0 && (
        <span className="text-xs text-ink-muted tabular-nums">−{formatRupiah(clamped)}</span>
      )}
      <button
        type="button"
        onClick={() => onApply(clamped)}
        className="rounded-md bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-brand-700"
      >
        Terapkan
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-md px-2 py-1 text-xs font-medium text-ink-muted transition hover:bg-subtle"
      >
        Batal
      </button>
    </div>
  );
}

/** Dialog menahan transaksi — beri label opsional (nama pelanggan / meja). */
function HoldDialog({
  total,
  itemCount,
  busy,
  onHold,
  onClose,
}: {
  total: number;
  itemCount: number;
  busy: boolean;
  onHold: (label: string) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  return (
    <Modal
      title="Tahan transaksi"
      subtitle={`${itemCount} item · ${formatRupiah(total)}`}
      onClose={onClose}
      busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        onHold(label.trim());
      }}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Tahan" />}
    >
      <Field label="Nama pelanggan / meja (opsional)">
        <Input value={label} onChange={setLabel} autoFocus placeholder="mis. Bu Ani / Meja 3" />
      </Field>
      <p className="mt-3 text-xs text-ink-muted">
        Keranjang disimpan dan bisa dipanggil lagi lewat tombol &quot;Tertahan&quot;. Stok belum
        dikurangi sampai transaksi dibayar.
      </p>
    </Modal>
  );
}

/** Daftar transaksi tertahan — panggil kembali ke keranjang atau hapus. */
function HeldListDialog({
  held,
  hasCart,
  busy,
  onResume,
  onDelete,
  onClose,
}: {
  held: HeldSaleRow[];
  hasCart: boolean;
  busy: boolean;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Transaksi tertahan" subtitle={`${held.length} tertahan`} onClose={onClose} busy={busy}>
      {hasCart && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Keranjang yang aktif sekarang akan diganti saat Anda memanggil transaksi.
        </p>
      )}
      {held.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-faint">Tidak ada transaksi tertahan.</p>
      ) : (
        <ul className="divide-y divide-line">
          {held.map((h) => (
            <li key={h.id} className="flex items-center gap-2 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{h.label || "Tanpa nama"}</p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {h.itemCount} item · {formatRupiah(h.total)} ·{" "}
                  {new Date(h.at).toLocaleString("id-ID", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
              <button
                onClick={() => onResume(h.id)}
                disabled={busy}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
              >
                Panggil
              </button>
              <button
                onClick={() => onDelete(h.id)}
                disabled={busy}
                aria-label={`Hapus transaksi ${h.label || "tertahan"}`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function Header({
  printerReady,
  onOpenShortcuts,
}: {
  printerReady: boolean;
  onOpenShortcuts: () => void;
}) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2.5">
      <h1 className="text-base font-bold">Kasir</h1>

      <div className="ml-auto flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="hidden items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted transition hover:bg-subtle hover:text-ink sm:inline-flex"
        >
          <span aria-hidden="true">?</span>
          Pintasan
        </button>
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

const POS_SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: "F1", desc: "Fokus & pilih kotak cari / scan barcode" },
  { keys: "F2", desc: "Buka dialog pembayaran" },
  { keys: "F4", desc: "Tahan transaksi (open bill)" },
  { keys: "F6", desc: "Lihat daftar transaksi tertahan" },
  { keys: "F8", desc: "Pilih / tambah pelanggan" },
  { keys: "F9", desc: "Atur diskon nota" },
  { keys: "Esc", desc: "Tutup editor / dialog aktif atau bersihkan pencarian" },
  { keys: "Enter", desc: "Tambah produk hasil scan / konfirmasi pembayaran" },
];

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Pintasan Keyboard Kasir" subtitle="Operasikan kasir lebih cepat tanpa mouse" onClose={onClose}>
      <ul className="divide-y divide-line">
        {POS_SHORTCUTS.map((s) => (
          <li key={s.keys} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <span className="text-ink-muted">{s.desc}</span>
            <kbd className="shrink-0 rounded-md border border-line bg-subtle px-2 py-1 text-xs font-semibold text-ink">
              {s.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="hidden rounded border border-line bg-subtle px-1.5 py-0.5 text-[10px] font-semibold leading-none text-ink-muted sm:inline">
      {children}
    </kbd>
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
