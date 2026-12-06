import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { useAuth } from "@/app/auth";
import { formatRupiah } from "@/domain/format";
import type {
  ProductUnit,
  ProductWithVariants,
  PurchaseOrderDetail,
  PurchaseOrderStatus,
  Supplier,
  Warehouse,
} from "@/domain/types";
import { Field, Input, Pagination, ErrorState, ArrowLeftIcon, XIcon } from "@/components";

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PO_STATUS: Record<PurchaseOrderStatus, { label: string; tone: string }> = {
  OPEN: { label: "Terbuka", tone: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  RECEIVED: { label: "Diterima", tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  CANCELLED: { label: "Dibatalkan", tone: "bg-subtle text-ink-muted" },
};

type FormInitial = {
  supplierId: string | null;
  note: string;
  poId?: string;
  poNumber?: string;
  lines: ReceiptLine[];
};

type View =
  | { mode: "list" }
  | { mode: "po" }
  | { mode: "receipt"; initial?: FormInitial }
  | { mode: "return" };

export function PembelianPage() {
  const { user } = useAuth();
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const r = await getRepo();
    const [orders, purchases, returns, catalog, suppliers, warehouses] = await Promise.all([
      r.listPurchaseOrders(100),
      r.listPurchases(100),
      r.listPurchaseReturns(100),
      r.listCatalog(),
      r.listSuppliers(),
      r.listWarehouses(),
    ]);
    return { orders, purchases, returns, catalog, suppliers, warehouses };
  });
  const orders = data?.orders ?? [];
  const purchases = data?.purchases ?? [];
  const returns = data?.returns ?? [];
  const catalog = data?.catalog ?? [];
  const suppliers = data?.suppliers ?? [];
  const warehouses = data?.warehouses ?? [];

  const [tab, setTab] = useState<"po" | "receipts" | "returns">("po");
  const [view, setView] = useState<View>({ mode: "list" });
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [poStatus, setPoStatus] = useState<"all" | PurchaseOrderStatus>("all");
  const listRows = tab === "returns" ? returns : purchases;

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (poStatus !== "all" && o.status !== poStatus) return false;
      if (!q) return true;
      return (
        o.number.toLowerCase().includes(q) || (o.supplierName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [orders, query, poStatus]);

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return listRows;
    return listRows.filter(
      (p) =>
        p.number.toLowerCase().includes(q) || (p.supplierName?.toLowerCase().includes(q) ?? false),
    );
  }, [listRows, query]);

  // Satu instance pagination untuk tab aktif (tipe baris bercampur → di-cast saat render).
  type Row = (typeof orders)[number] | (typeof purchases)[number];
  const activeData = (tab === "po" ? filteredOrders : filteredList) as Row[];
  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(activeData, `${tab}|${query}|${poStatus}`, 10);
  const unitLabel = tab === "po" ? "PO" : tab === "returns" ? "retur" : "nota";

  // Peta varianId → {units, baseCost, label} dari katalog (untuk prefill PO).
  const variantMeta = useMemo(() => {
    const m = new Map<string, { units: ProductUnit[]; baseCost: number; label: string }>();
    for (const p of catalog) {
      const units = p.units.length
        ? p.units
        : [{ id: "base", name: p.unit, factor: 1, isBase: true }];
      for (const v of p.variants) {
        const label =
          v.variantName && v.variantName !== "Default"
            ? `${p.name} – ${v.variantName}`
            : p.name;
        m.set(v.id, { units, baseCost: v.costPrice, label });
      }
    }
    return m;
  }, [catalog]);

  async function startReceive(poId: string) {
    setError(null);
    try {
      const repo = await getRepo();
      const po = await repo.getPurchaseOrder(poId);
      if (!po) throw new Error("PO tidak ditemukan");
      setView({ mode: "receipt", initial: buildInitial(po, variantMeta) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat PO");
    }
  }

  async function cancelPO(poId: string) {
    setError(null);
    try {
      const repo = await getRepo();
      await repo.cancelPurchaseOrder(poId);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membatalkan PO");
    }
  }

  if (view.mode === "po") {
    return (
      <PurchaseForm
        mode="po"
        catalog={catalog}
        suppliers={suppliers}
        warehouses={warehouses}
        cashierId={user?.id}
        onCancel={() => setView({ mode: "list" })}
        onSaved={() => {
          setView({ mode: "list" });
          setTab("po");
          reload();
        }}
        onError={setError}
        error={error}
      />
    );
  }
  if (view.mode === "receipt") {
    return (
      <PurchaseForm
        mode="receipt"
        catalog={catalog}
        suppliers={suppliers}
        warehouses={warehouses}
        cashierId={user?.id}
        initial={view.initial}
        onCancel={() => setView({ mode: "list" })}
        onSaved={() => {
          setView({ mode: "list" });
          setTab("receipts");
          reload();
        }}
        onError={setError}
        error={error}
      />
    );
  }
  if (view.mode === "return") {
    return (
      <PurchaseForm
        mode="return"
        catalog={catalog}
        suppliers={suppliers}
        warehouses={warehouses}
        cashierId={user?.id}
        onCancel={() => setView({ mode: "list" })}
        onSaved={() => {
          setView({ mode: "list" });
          setTab("returns");
          reload();
        }}
        onError={setError}
        error={error}
      />
    );
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pembelian</h1>
        <p className="text-sm text-ink-muted">Pesanan (PO) &amp; penerimaan barang dari supplier</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            <TabBtn active={tab === "po"} onClick={() => setTab("po")}>
              Pesanan (PO)
            </TabBtn>
            <TabBtn active={tab === "receipts"} onClick={() => setTab("receipts")}>
              Riwayat Terima
            </TabBtn>
            <TabBtn active={tab === "returns"} onClick={() => setTab("returns")}>
              Retur
            </TabBtn>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setError(null);
                setView({ mode: "po" });
              }}
              className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
            >
              + Buat PO
            </button>
            <button
              onClick={() => {
                setError(null);
                setView({ mode: "return" });
              }}
              className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-red-500 hover:text-red-600"
            >
              + Buat Retur
            </button>
            <button
              onClick={() => {
                setError(null);
                setView({ mode: "receipt" });
              }}
              className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              + Terima Barang
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nomor / supplier…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          {tab === "po" && (
            <select
              value={poStatus}
              onChange={(e) => setPoStatus(e.target.value as typeof poStatus)}
              aria-label="Filter status PO"
              className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              <option value="all">Semua status</option>
              <option value="OPEN">Terbuka</option>
              <option value="RECEIVED">Diterima</option>
              <option value="CANCELLED">Dibatalkan</option>
            </select>
          )}
        </div>

        {tab === "po" ? (
          <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-line text-left text-xs text-ink-muted">
                  <th className="px-4 py-3 font-semibold">No. PO</th>
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Estimasi</th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loadError ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-0">
                      <ErrorState message={loadError} onRetry={reload} />
                    </td>
                  </tr>
                ) : loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                      Memuat…
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                      Belum ada PO. Klik “+ Buat PO”.
                    </td>
                  </tr>
                ) : pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                      Tidak ada PO cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  (pageRows as typeof orders).map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3 font-medium tabular-nums">{o.number}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                        {fmtAt(o.at)}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">{o.supplierName ?? "–"}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${PO_STATUS[o.status].tone}`}
                        >
                          {PO_STATUS[o.status].label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatRupiah(o.total)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {o.status === "OPEN" ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => startReceive(o.id)}
                              className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"
                            >
                              Terima
                            </button>
                            <button
                              onClick={() => cancelPO(o.id)}
                              className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:border-red-500 hover:text-red-600"
                            >
                              Batalkan
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-ink-faint">–</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-line text-left text-xs text-ink-muted">
                  <th className="px-4 py-3 font-semibold">Nota</th>
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 text-right font-semibold">Baris</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loadError ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-0">
                      <ErrorState message={loadError} onRetry={reload} />
                    </td>
                  </tr>
                ) : loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                      Memuat…
                    </td>
                  </tr>
                ) : listRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                      {tab === "returns" ? "Belum ada retur." : "Belum ada penerimaan."}
                    </td>
                  </tr>
                ) : pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                      Tidak ada data cocok dengan pencarian.
                    </td>
                  </tr>
                ) : (
                  (pageRows as typeof purchases).map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-medium tabular-nums">{p.number}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                        {fmtAt(p.at)}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">{p.supplierName ?? "–"}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-muted">{p.itemCount}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatRupiah(p.total)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          unit={unitLabel}
        />
      </div>

      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
        active ? "bg-card text-ink shadow-card" : "text-ink-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

// ---- Form pesanan / penerimaan (generik) ----

type PickItem = {
  variantId: string;
  productId: string;
  label: string;
  sku: string | null;
  units: ProductUnit[];
  baseCost: number;
  baseStock: number;
};

type ReceiptLine = {
  key: string;
  variantId: string;
  name: string;
  units: ProductUnit[];
  baseCost: number;
  baseStock?: number;
  unitName: string;
  unitFactor: number;
  qty: string;
  unitCost: string;
  batchNo?: string; // hanya penerimaan
  expiryDate?: string; // hanya penerimaan (YYYY-MM-DD)
};

function baseUnits(p: ProductWithVariants): ProductUnit[] {
  return p.units.length ? p.units : [{ id: "base", name: p.unit, factor: 1, isBase: true }];
}

/** Bangun data awal form penerimaan dari sebuah PO. */
function buildInitial(
  po: PurchaseOrderDetail,
  meta: Map<string, { units: ProductUnit[]; baseCost: number; label: string }>,
): FormInitial {
  const lines: ReceiptLine[] = po.items.map((it, i) => {
    const m = meta.get(it.variantId);
    const units =
      m?.units ?? [{ id: "base", name: it.unitName, factor: it.unitFactor, isBase: true }];
    return {
      key: `${it.variantId}-${i}`,
      variantId: it.variantId,
      name: m?.label ?? it.name,
      units,
      baseCost: m?.baseCost ?? Math.round(it.unitCost / (it.unitFactor || 1)),
      unitName: it.unitName,
      unitFactor: it.unitFactor,
      qty: String(it.qty),
      unitCost: String(it.unitCost),
    };
  });
  return {
    supplierId: po.supplierId,
    note: po.note ?? "",
    poId: po.id,
    poNumber: po.number,
    lines,
  };
}

function PurchaseForm({
  mode,
  catalog,
  suppliers,
  warehouses,
  cashierId,
  initial,
  onCancel,
  onSaved,
  onError,
  error,
}: {
  mode: "po" | "receipt" | "return";
  catalog: ProductWithVariants[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  cashierId?: string;
  initial?: FormInitial;
  onCancel: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
  error: string | null;
}) {
  const isPo = mode === "po";
  const isReturn = mode === "return";
  const isReceipt = mode === "receipt";
  const showWarehouse = isReceipt && warehouses.length > 1;
  const picks = useMemo<PickItem[]>(() => {
    const out: PickItem[] = [];
    for (const p of catalog) {
      if (!p.isActive) continue;
      for (const v of p.variants) {
        if (!v.isActive) continue;
        const label =
          v.variantName && v.variantName !== "Default"
            ? `${p.name} – ${v.variantName}`
            : p.name;
        out.push({
          variantId: v.id,
          productId: p.id,
          label,
          sku: v.sku,
          units: baseUnits(p),
          baseCost: v.costPrice,
          baseStock: v.stock,
        });
      }
    }
    return out;
  }, [catalog]);

  const [supplierList, setSupplierList] = useState<Supplier[]>(suppliers);
  const [supplierId, setSupplierId] = useState<string>(initial?.supplierId ?? "");
  const [newSupplier, setNewSupplier] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);

  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>(initial?.lines ?? []);
  const [note, setNote] = useState(initial?.note ?? "");
  const [warehouseId, setWarehouseId] = useState<string>(
    () => warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "",
  );
  const [paymentType, setPaymentType] = useState<"CASH" | "CREDIT">("CASH");
  const [downPayment, setDownPayment] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [pending, setPending] = useState(false);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return picks
      .filter(
        (p) =>
          p.label.toLowerCase().includes(q) || (p.sku?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 8);
  }, [picks, search]);

  const total = useMemo(
    () => lines.reduce((s, l) => s + (Number(l.unitCost) || 0) * (Number(l.qty) || 0), 0),
    [lines],
  );

  function addLine(p: PickItem) {
    const base = p.units.find((u) => u.isBase) ?? p.units[0];
    setLines((prev) => [
      ...prev,
      {
        key: `${p.variantId}-${Date.now()}`,
        variantId: p.variantId,
        name: p.label,
        units: p.units,
        baseCost: p.baseCost,
        baseStock: p.baseStock,
        unitName: base.name,
        unitFactor: base.factor,
        qty: "1",
        unitCost: String(p.baseCost * base.factor),
      },
    ]);
    setSearch("");
  }

  function patch(key: string, upd: Partial<ReceiptLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...upd } : l)));
  }

  function changeUnit(key: string, unitName: string) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const u = l.units.find((x) => x.name === unitName) ?? l.units[0];
        return { ...l, unitName: u.name, unitFactor: u.factor, unitCost: String(l.baseCost * u.factor) };
      }),
    );
  }

  async function createSupplierInline() {
    const name = newSupplier.trim();
    if (!name) return;
    onError(null);
    try {
      const repo = await getRepo();
      const id = await repo.createSupplier({ name });
      const s: Supplier = { id, name, phone: null, address: null, isActive: true };
      setSupplierList((prev) => [...prev, s].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplierId(id);
      setNewSupplier("");
      setAddingSupplier(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menambah supplier");
    }
  }

  async function submit() {
    onError(null);
    if (!lines.length) {
      onError("Tambahkan minimal satu barang");
      return;
    }
    for (const l of lines) {
      if (!(Number(l.qty) > 0)) {
        onError(`Jumlah untuk "${l.name}" harus lebih dari 0`);
        return;
      }
    }
    if (isReceipt && paymentType === "CREDIT" && !supplierId) {
      onError("Pembelian kredit butuh supplier. Pilih supplier terlebih dahulu.");
      return;
    }
    setPending(true);
    try {
      const repo = await getRepo();
      const payload = {
        supplierId: supplierId || null,
        note: note || undefined,
        userId: cashierId,
        warehouseId: isReceipt ? warehouseId || undefined : undefined,
        items: lines.map((l) => ({
          variantId: l.variantId,
          qty: Number(l.qty) || 0,
          unitName: l.unitName,
          unitFactor: l.unitFactor,
          unitCost: Number(l.unitCost) || 0,
          batchNo: isReceipt ? l.batchNo?.trim() || null : null,
          expiryDate: isReceipt ? l.expiryDate || null : null,
        })),
      };
      if (isPo) await repo.createPurchaseOrder(payload);
      else if (isReturn) await repo.createPurchaseReturn(payload);
      else
        await repo.createPurchase({
          ...payload,
          purchaseOrderId: initial?.poId ?? null,
          paymentType,
          downPayment: paymentType === "CREDIT" ? Number(downPayment) || 0 : 0,
          dueDate: paymentType === "CREDIT" ? dueDate || null : null,
        });
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setPending(false);
    }
  }

  const title = isPo ? "Buat Pesanan (PO)" : isReturn ? "Retur Pembelian" : "Terima Barang";
  const subtitle = isPo
    ? "Pesanan ke supplier (belum menambah stok)"
    : isReturn
      ? "Barang keluar ke supplier · stok berkurang & HPP dikoreksi"
      : initial?.poNumber
        ? `Dari ${initial.poNumber} · stok & HPP akan diperbarui`
        : "Stok bertambah & HPP diperbarui (rata-rata bergerak)";
  const submitLabel = isPo ? "Simpan PO" : isReturn ? "Simpan Retur" : "Simpan Penerimaan";
  const unitCostLabel = isPo ? "Estimasi / satuan" : isReturn ? "Biaya retur / satuan" : "Harga / satuan";

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-panel px-6 py-4">
        <button
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Kembali
        </button>
        <div>
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-sm text-ink-muted">{subtitle}</p>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-5">
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {showWarehouse && (
            <Field label="Masuk ke Gudang">
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Supplier (opsional)">
            {addingSupplier ? (
              <div className="flex gap-2">
                <Input value={newSupplier} onChange={setNewSupplier} placeholder="Nama supplier baru" autoFocus />
                <button
                  type="button"
                  onClick={createSupplierInline}
                  className="shrink-0 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white"
                >
                  Simpan
                </button>
                <button
                  type="button"
                  onClick={() => setAddingSupplier(false)}
                  className="shrink-0 rounded-lg border border-line px-3 text-sm"
                >
                  Batal
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                >
                  <option value="">Tanpa supplier</option>
                  {supplierList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setAddingSupplier(true)}
                  className="shrink-0 rounded-lg border border-line px-3 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
                >
                  + Baru
                </button>
              </div>
            )}
          </Field>
          <Field label="Catatan (opsional)">
            <Input value={note} onChange={setNote} placeholder="mis. nota #123 / termin" />
          </Field>
        </div>

        {isReceipt && (
          <div className="mb-4 rounded-xl border border-line bg-card p-4">
            <p className="mb-2 text-sm font-semibold">Pembayaran</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPaymentType("CASH")}
                className={[
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                  paymentType === "CASH"
                    ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300"
                    : "border-line text-ink-muted hover:bg-subtle",
                ].join(" ")}
              >
                Tunai (lunas)
              </button>
              <button
                type="button"
                onClick={() => setPaymentType("CREDIT")}
                className={[
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                  paymentType === "CREDIT"
                    ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300"
                    : "border-line text-ink-muted hover:bg-subtle",
                ].join(" ")}
              >
                Kredit / Tempo
              </button>
            </div>
            {paymentType === "CREDIT" && (
              <>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Uang muka / DP (opsional)">
                    <input
                      value={downPayment}
                      onChange={(e) => setDownPayment(e.target.value.replace(/[^\d]/g, ""))}
                      inputMode="numeric"
                      placeholder="0"
                      className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    />
                  </Field>
                  <Field label="Jatuh tempo (opsional)">
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    />
                  </Field>
                </div>
                <p className="mt-2 text-xs text-ink-muted">
                  Sisa{" "}
                  <b className="tabular-nums text-amber-600 dark:text-amber-400">
                    {formatRupiah(Math.max(0, total - (Number(downPayment) || 0)))}
                  </b>{" "}
                  dicatat sebagai hutang supplier.
                </p>
              </>
            )}
          </div>
        )}

        <div className="relative mb-3">
          <Field label="Tambah barang">
            <Input value={search} onChange={setSearch} placeholder="Cari nama / SKU produk…" />
          </Field>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-card shadow-pop">
              {matches.map((m) => (
                <li key={m.variantId}>
                  <button
                    type="button"
                    onClick={() => addLine(m)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-ink-faint tabular-nums">
                      {isReturn ? `stok ${m.baseStock}` : m.sku ?? ""} · HPP {formatRupiah(m.baseCost)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="max-h-[60vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="px-3 py-2.5 font-semibold">Barang</th>
                <th className="px-3 py-2.5 font-semibold">Satuan</th>
                <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                <th className="px-3 py-2.5 text-right font-semibold">{unitCostLabel}</th>
                {isReceipt && <th className="px-3 py-2.5 font-semibold">No. Batch</th>}
                {isReceipt && <th className="px-3 py-2.5 font-semibold">Kedaluwarsa</th>}
                <th className="px-3 py-2.5 text-right font-semibold">Subtotal</th>
                <th className="px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={isReceipt ? 8 : 6} className="px-3 py-8 text-center text-ink-faint">
                    Belum ada barang. Cari &amp; pilih di atas.
                  </td>
                </tr>
              ) : (
                lines.map((l) => (
                  <tr key={l.key}>
                    <td className="px-3 py-2 font-medium">
                      {l.name}
                      {isReturn && (
                        <span className="block text-xs font-normal text-ink-faint tabular-nums">
                          stok: {l.baseStock ?? 0}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {l.units.length > 1 ? (
                        <select
                          value={l.unitName}
                          onChange={(e) => changeUnit(l.key, e.target.value)}
                          className="rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
                        >
                          {l.units.map((u) => (
                            <option key={u.id} value={u.name}>
                              {u.name}
                              {u.factor > 1 ? ` (${u.factor})` : ""}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-ink-muted">{l.unitName}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        value={l.qty}
                        onChange={(e) => patch(l.key, { qty: e.target.value })}
                        inputMode="numeric"
                        className="h-9 w-16 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        value={l.unitCost}
                        onChange={(e) => patch(l.key, { unitCost: e.target.value })}
                        inputMode="numeric"
                        className="h-9 w-28 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                      />
                    </td>
                    {isReceipt && (
                      <td className="px-3 py-2">
                        <input
                          value={l.batchNo ?? ""}
                          onChange={(e) => patch(l.key, { batchNo: e.target.value })}
                          placeholder="opsional"
                          aria-label={`No. batch ${l.name}`}
                          className="h-9 w-24 rounded-lg border border-line bg-subtle px-2 text-sm outline-none focus:border-brand-500 focus:bg-card"
                        />
                      </td>
                    )}
                    {isReceipt && (
                      <td className="px-3 py-2">
                        <input
                          type="date"
                          value={l.expiryDate ?? ""}
                          onChange={(e) => patch(l.key, { expiryDate: e.target.value })}
                          aria-label={`Tgl kedaluwarsa ${l.name}`}
                          className="h-9 rounded-lg border border-line bg-subtle px-2 text-sm text-ink outline-none focus:border-brand-500 focus:bg-card"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatRupiah((Number(l.unitCost) || 0) * (Number(l.qty) || 0))}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        aria-label={`Hapus ${l.name}`}
                      >
                        <XIcon className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            {isPo ? "Estimasi total:" : isReturn ? "Nilai retur:" : "Total pengeluaran:"}{" "}
            <b className="text-lg tabular-nums text-ink">{formatRupiah(total)}</b>
          </p>
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className="rounded-xl border border-line px-5 py-2.5 text-sm font-medium transition hover:bg-subtle"
            >
              Batal
            </button>
            <button
              onClick={submit}
              disabled={pending || lines.length === 0}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              {pending ? "Menyimpan…" : submitLabel}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
