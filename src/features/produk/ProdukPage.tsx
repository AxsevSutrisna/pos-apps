import { useMemo, useState } from "react";
import { formatRupiah } from "@/domain/format";
import { useAsyncData } from "@/hooks/useAsyncData";
import { getRepo } from "@/data/repo";
import type { ProductRow } from "@/domain/types";
import { useAuth } from "@/app/auth";
import { Field, Input, Modal, ModalFooter, StockBadge } from "@/components";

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
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Produk &amp; Stok</h1>
        <p className="text-sm text-ink-muted">
          {products.length} produk · katalog, harga &amp; stok real-time
        </p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama / SKU / barcode / kategori…"
            className="min-w-0 flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <p className="text-sm text-ink-muted">
            Nilai stok (modal):{" "}
            <b className="tabular-nums text-ink">
              {formatRupiah(totalStockValue)}
            </b>
          </p>
          {canManage && (
            <button
              onClick={() => {
                setShowForm(true);
                setError(null);
              }}
              className="shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              + Tambah Produk
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Produk</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 text-right font-semibold">Harga Jual</th>
                <th className="px-4 py-3 text-right font-semibold">Stok</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada produk cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-ink-faint tabular-nums">
                        {p.sku ?? "—"}
                        {p.barcode ? ` · ${p.barcode}` : ""} · {p.unit}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{p.categoryName ?? "—"}</td>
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
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
                        >
                          Sesuaikan
                        </button>
                      ) : (
                        <span className="text-xs text-ink-faint">—</span>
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
    </div>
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
    <Modal
      title="Tambah Produk"
      subtitle="Lengkapi data produk baru"
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      busy={pending}
      footer={<ModalFooter pending={pending} onClose={onClose} label="Simpan Produk" />}
    >
      <div className="space-y-3">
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
      </div>
    </Modal>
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
    <Modal
      title="Sesuaikan Stok"
      subtitle={product.name}
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      footer={<ModalFooter pending={pending} onClose={onClose} label="Simpan Penyesuaian" />}
    >
      <div className="space-y-3">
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
      </div>
    </Modal>
  );
}

