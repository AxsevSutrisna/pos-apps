import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatRupiah } from "@/domain/format";
import { useAsyncData } from "@/hooks/useAsyncData";
import { getRepo } from "@/data/repo";
import type { ProductRow } from "@/domain/types";
import { useAuth } from "@/app/auth";
import { DialogButtons, Field, Input, Overlay, StockBadge } from "@/components";

export function ProdukPage() {
  const { can } = useAuth();
  const canManage = can("produk.manage");
  const { data, loading, reload } = useAsyncData(() =>
    getRepo().then((r) => r.listProductsWithStock()),
  );
  const products = data ?? [];

  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [adjustFor, setAdjustFor] = useState<ProductRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.categoryName?.toLowerCase().includes(q),
    );
  }, [products, query]);

  const totalStockValue = useMemo(
    () => products.reduce((s, p) => s + p.costPrice * Math.max(0, p.stock), 0),
    [products],
  );

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
            ← Beranda
          </Link>
          <h1 className="text-lg font-bold">Produk &amp; Stok</h1>
          <span className="ml-1 text-sm text-slate-400">{products.length} item</span>
          {canManage && (
            <button
              onClick={() => {
                setShowForm(true);
                setError(null);
              }}
              className="ml-auto rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-600"
            >
              + Tambah Produk
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-5xl p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama / SKU / barcode / kategori…"
            className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-900"
          />
          <p className="text-sm text-slate-500">
            Nilai stok (modal):{" "}
            <b className="tabular-nums text-slate-700 dark:text-slate-200">
              {formatRupiah(totalStockValue)}
            </b>
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800">
                <th className="px-4 py-3 font-semibold">Produk</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 text-right font-semibold">Harga Jual</th>
                <th className="px-4 py-3 text-right font-semibold">Stok</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Memuat…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Tidak ada produk cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-slate-400 tabular-nums">
                        {p.sku ?? "—"}
                        {p.barcode ? ` · ${p.barcode}` : ""} · {p.unit}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{p.categoryName ?? "—"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatRupiah(p.sellPrice)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <StockBadge qty={p.stock} unit={p.unit} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage ? (
                        <button
                          onClick={() => {
                            setAdjustFor(p);
                            setError(null);
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:border-teal-600 hover:text-teal-700 dark:border-slate-700 dark:hover:text-teal-400"
                        >
                          Sesuaikan
                        </button>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <AddProductDialog
          onClose={() => setShowForm(false)}
          onSaved={() => {
            setShowForm(false);
            reload();
          }}
          onError={setError}
        />
      )}

      {adjustFor && (
        <AdjustStockDialog
          product={adjustFor}
          onClose={() => setAdjustFor(null)}
          onSaved={() => {
            setAdjustFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </main>
  );
}

// ---- Dialog: tambah produk ----

function AddProductDialog({
  onClose,
  onSaved,
  onError,
}: {
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: "",
    categoryName: "",
    sku: "",
    barcode: "",
    unit: "pcs",
    costPrice: "",
    sellPrice: "",
    openingStock: "",
  });

  const set = (k: keyof typeof form) => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.createProduct({
        name: form.name,
        categoryName: form.categoryName || undefined,
        sku: form.sku || undefined,
        barcode: form.barcode || undefined,
        unit: form.unit || undefined,
        costPrice: Number(form.costPrice) || 0,
        sellPrice: Number(form.sellPrice) || 0,
        openingStock: Number(form.openingStock) || 0,
      });
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan produk");
    } finally {
      setPending(false);
    }
  }

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-lg font-bold">Tambah Produk</h2>
        <Field label="Nama produk *">
          <Input value={form.name} onChange={set("name")} autoFocus required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kategori">
            <Input value={form.categoryName} onChange={set("categoryName")} placeholder="mis. Minuman" />
          </Field>
          <Field label="Satuan">
            <Input value={form.unit} onChange={set("unit")} placeholder="pcs" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="SKU">
            <Input value={form.sku} onChange={set("sku")} />
          </Field>
          <Field label="Barcode">
            <Input value={form.barcode} onChange={set("barcode")} inputMode="numeric" />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Harga beli">
            <Input value={form.costPrice} onChange={set("costPrice")} inputMode="numeric" />
          </Field>
          <Field label="Harga jual *">
            <Input value={form.sellPrice} onChange={set("sellPrice")} inputMode="numeric" required />
          </Field>
          <Field label="Stok awal">
            <Input value={form.openingStock} onChange={set("openingStock")} inputMode="numeric" />
          </Field>
        </div>
        <DialogButtons pending={pending} onClose={onClose} label="Simpan Produk" />
      </form>
    </Overlay>
  );
}

// ---- Dialog: sesuaikan stok (opname) ----

function AdjustStockDialog({
  product,
  onClose,
  onSaved,
  onError,
}: {
  product: ProductRow;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [pending, setPending] = useState(false);
  const [target, setTarget] = useState(String(product.stock));
  const [note, setNote] = useState("");

  const delta = (Number(target) || 0) - product.stock;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    if (delta === 0) {
      onClose();
      return;
    }
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.adjustStock(product.id, delta, note || "Opname");
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyesuaikan stok");
    } finally {
      setPending(false);
    }
  }

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-lg font-bold">Sesuaikan Stok</h2>
        <p className="text-sm text-slate-500">{product.name}</p>
        <p className="text-sm">
          Stok sekarang:{" "}
          <b className="tabular-nums">
            {product.stock} {product.unit}
          </b>
        </p>
        <Field label={`Stok fisik sebenarnya (${product.unit})`}>
          <Input value={target} onChange={setTarget} inputMode="numeric" autoFocus />
        </Field>
        {delta !== 0 && (
          <p className={`text-sm font-medium ${delta > 0 ? "text-emerald-600" : "text-red-600"}`}>
            Mutasi: {delta > 0 ? "+" : ""}
            {delta} {product.unit}
          </p>
        )}
        <Field label="Catatan (opsional)">
          <Input value={note} onChange={setNote} placeholder="mis. hasil opname bulanan" />
        </Field>
        <DialogButtons pending={pending} onClose={onClose} label="Simpan Penyesuaian" />
      </form>
    </Overlay>
  );
}

