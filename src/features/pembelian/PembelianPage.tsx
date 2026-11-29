import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useAuth } from "@/app/auth";
import { formatRupiah } from "@/domain/format";
import type { ProductUnit, ProductWithVariants, Supplier } from "@/domain/types";
import { Field, Input } from "@/components";

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PembelianPage() {
  const { user } = useAuth();
  const { data, loading, reload } = useAsyncData(async () => {
    const r = await getRepo();
    const [purchases, catalog, suppliers] = await Promise.all([
      r.listPurchases(100),
      r.listCatalog(),
      r.listSuppliers(),
    ]);
    return { purchases, catalog, suppliers };
  });
  const purchases = data?.purchases ?? [];
  const catalog = data?.catalog ?? [];
  const suppliers = data?.suppliers ?? [];

  const [mode, setMode] = useState<"list" | "new">("list");
  const [error, setError] = useState<string | null>(null);

  if (mode === "new") {
    return (
      <ReceiptForm
        catalog={catalog}
        suppliers={suppliers}
        cashierId={user?.id}
        onCancel={() => setMode("list")}
        onSaved={() => {
          setMode("list");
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
        <p className="text-sm text-ink-muted">Penerimaan barang dari supplier (menambah stok &amp; HPP rata-rata)</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">{purchases.length} nota pembelian</p>
          <button
            onClick={() => {
              setError(null);
              setMode("new");
            }}
            className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            + Terima Barang
          </button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Nota</th>
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Supplier</th>
                <th className="px-4 py-3 text-right font-semibold">Baris</th>
                <th className="px-4 py-3 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : purchases.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Belum ada pembelian. Klik “+ Terima Barang”.
                  </td>
                </tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-medium tabular-nums">{p.number}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                      {fmtAt(p.at)}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{p.supplierName ?? "—"}</td>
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
      </div>

      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </div>
  );
}

// ---- Form penerimaan barang ----

type PickItem = {
  variantId: string;
  productId: string;
  label: string;
  sku: string | null;
  units: ProductUnit[];
  baseCost: number;
};

type ReceiptLine = {
  key: string;
  variantId: string;
  name: string;
  units: ProductUnit[];
  baseCost: number;
  unitName: string;
  unitFactor: number;
  qty: string;
  unitCost: string;
};

function baseUnits(p: ProductWithVariants): ProductUnit[] {
  return p.units.length ? p.units : [{ id: "base", name: p.unit, factor: 1, isBase: true }];
}

function ReceiptForm({
  catalog,
  suppliers,
  cashierId,
  onCancel,
  onSaved,
  onError,
  error,
}: {
  catalog: ProductWithVariants[];
  suppliers: Supplier[];
  cashierId?: string;
  onCancel: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
  error: string | null;
}) {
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
        });
      }
    }
    return out;
  }, [catalog]);

  const [supplierList, setSupplierList] = useState<Supplier[]>(suppliers);
  const [supplierId, setSupplierId] = useState<string>("");
  const [newSupplier, setNewSupplier] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);

  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [note, setNote] = useState("");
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
        return {
          ...l,
          unitName: u.name,
          unitFactor: u.factor,
          unitCost: String(l.baseCost * u.factor), // default; bisa diubah
        };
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
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.createPurchase({
        supplierId: supplierId || null,
        note: note || undefined,
        userId: cashierId,
        items: lines.map((l) => ({
          variantId: l.variantId,
          qty: Number(l.qty) || 0,
          unitName: l.unitName,
          unitFactor: l.unitFactor,
          unitCost: Number(l.unitCost) || 0,
        })),
      });
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan penerimaan");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-panel px-6 py-4">
        <button
          onClick={onCancel}
          className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
        >
          ← Kembali
        </button>
        <div>
          <h1 className="text-xl font-bold">Terima Barang</h1>
          <p className="text-sm text-ink-muted">Stok bertambah &amp; HPP diperbarui (rata-rata bergerak)</p>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-5">
        {/* Supplier */}
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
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
                  <option value="">— Tanpa supplier —</option>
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

        {/* Pencarian barang */}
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
                      {m.sku ?? ""} · HPP {formatRupiah(m.baseCost)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Baris penerimaan */}
        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-3 py-2.5 font-semibold">Barang</th>
                <th className="px-3 py-2.5 font-semibold">Satuan</th>
                <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                <th className="px-3 py-2.5 text-right font-semibold">Harga / satuan</th>
                <th className="px-3 py-2.5 text-right font-semibold">Subtotal</th>
                <th className="px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-ink-faint">
                    Belum ada barang. Cari &amp; pilih di atas.
                  </td>
                </tr>
              ) : (
                lines.map((l) => (
                  <tr key={l.key}>
                    <td className="px-3 py-2 font-medium">{l.name}</td>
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
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatRupiah((Number(l.unitCost) || 0) * (Number(l.qty) || 0))}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                        className="rounded-lg p-1.5 text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        aria-label={`Hapus ${l.name}`}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Total + aksi */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            Total pengeluaran:{" "}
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
              {pending ? "Menyimpan…" : "Simpan Penerimaan"}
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
