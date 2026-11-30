import { useMemo, useState } from "react";
import { formatRupiah } from "@/domain/format";
import { useAsyncData } from "@/hooks/useAsyncData";
import { getRepo } from "@/data/repo";
import type {
  CustomerGroup,
  ProductUnit,
  ProductWithVariants,
  VariantRow,
} from "@/domain/types";
import { useAuth } from "@/app/auth";
import { Field, Input, Modal, ModalFooter, StockBadge } from "@/components";

export function ProdukPage() {
  const { can } = useAuth();
  const canManage = can("produk.manage");
  const { data, loading, reload } = useAsyncData(async () => {
    const r = await getRepo();
    const [catalog, groups] = await Promise.all([r.listCatalog(), r.listCustomerGroups()]);
    return { catalog, groups };
  });
  const products = data?.catalog ?? [];
  const groups = data?.groups ?? [];

  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showGroups, setShowGroups] = useState(false);
  const [variantFor, setVariantFor] = useState<{
    product: ProductWithVariants;
    variant?: VariantRow;
  } | null>(null);
  const [adjustFor, setAdjustFor] = useState<VariantRow | null>(null);
  const [deleteFor, setDeleteFor] = useState<VariantRow | null>(null);
  const [unitsFor, setUnitsFor] = useState<ProductWithVariants | null>(null);
  const [priceFor, setPriceFor] = useState<{ product: ProductWithVariants; variant: VariantRow } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const searching = query.trim().length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      if (
        p.name.toLowerCase().includes(q) ||
        (p.categoryName?.toLowerCase().includes(q) ?? false)
      )
        return true;
      return p.variants.some(
        (v) =>
          v.variantName.toLowerCase().includes(q) ||
          (v.sku?.toLowerCase().includes(q) ?? false) ||
          (v.barcode?.toLowerCase().includes(q) ?? false),
      );
    });
  }, [products, query]);

  const totalStockValue = useMemo(
    () =>
      products.reduce(
        (s, p) =>
          s + p.variants.reduce((x, v) => x + v.costPrice * Math.max(0, v.stock), 0),
        0,
      ),
    [products],
  );

  const variantCount = useMemo(
    () => products.reduce((s, p) => s + p.variants.length, 0),
    [products],
  );

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Produk &amp; Stok</h1>
        <p className="text-sm text-ink-muted">
          {products.length} produk · {variantCount} varian · harga &amp; stok real-time
        </p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama / varian / SKU / barcode / kategori…"
            className="min-w-0 flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <p className="text-sm text-ink-muted">
            Nilai stok (modal):{" "}
            <b className="tabular-nums text-ink">{formatRupiah(totalStockValue)}</b>
          </p>
          {canManage && (
            <>
              <button
                onClick={() => {
                  setShowGroups(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Grup Harga
              </button>
              <button
                onClick={() => {
                  setShowAddProduct(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
              >
                + Tambah Produk
              </button>
            </>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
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
                filtered.map((p) => {
                  const open = searching || expanded.has(p.id);
                  const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
                  return (
                    <ProductRows
                      key={p.id}
                      product={p}
                      open={open}
                      totalStock={totalStock}
                      canManage={canManage}
                      onToggle={() => toggle(p.id)}
                      onAddVariant={() => {
                        setVariantFor({ product: p });
                        setError(null);
                      }}
                      onManageUnits={() => {
                        setUnitsFor(p);
                        setError(null);
                      }}
                      onEditVariant={(v) => {
                        setVariantFor({ product: p, variant: v });
                        setError(null);
                      }}
                      onAdjust={(v) => {
                        setAdjustFor(v);
                        setError(null);
                      }}
                      onEditPrices={(v) => {
                        setPriceFor({ product: p, variant: v });
                        setError(null);
                      }}
                      onDelete={(v) => {
                        setDeleteFor(v);
                        setError(null);
                      }}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAddProduct && (
        <AddProductDialog
          onClose={() => setShowAddProduct(false)}
          onSaved={() => {
            setShowAddProduct(false);
            reload();
          }}
          onError={setError}
        />
      )}

      {variantFor && (
        <VariantDialog
          product={variantFor.product}
          variant={variantFor.variant}
          onClose={() => setVariantFor(null)}
          onSaved={() => {
            setVariantFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {adjustFor && (
        <AdjustStockDialog
          variant={adjustFor}
          onClose={() => setAdjustFor(null)}
          onSaved={() => {
            setAdjustFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {deleteFor && (
        <DeleteVariantDialog
          variant={deleteFor}
          onClose={() => setDeleteFor(null)}
          onSaved={() => {
            setDeleteFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {unitsFor && (
        <UnitsDialog
          product={unitsFor}
          onClose={() => setUnitsFor(null)}
          onChanged={reload}
          onError={setError}
        />
      )}

      {priceFor && (
        <PriceDialog
          product={priceFor.product}
          variant={priceFor.variant}
          groups={groups}
          onClose={() => setPriceFor(null)}
          onSaved={() => {
            setPriceFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {showGroups && (
        <GroupsDialog
          groups={groups}
          onClose={() => setShowGroups(false)}
          onChanged={reload}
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

// ---- Baris produk + sub-baris varian ----

function ProductRows({
  product,
  open,
  totalStock,
  canManage,
  onToggle,
  onAddVariant,
  onManageUnits,
  onEditVariant,
  onAdjust,
  onEditPrices,
  onDelete,
}: {
  product: ProductWithVariants;
  open: boolean;
  totalStock: number;
  canManage: boolean;
  onToggle: () => void;
  onAddVariant: () => void;
  onManageUnits: () => void;
  onEditVariant: (v: VariantRow) => void;
  onAdjust: (v: VariantRow) => void;
  onEditPrices: (v: VariantRow) => void;
  onDelete: (v: VariantRow) => void;
}) {
  const prices = product.variants.map((v) => v.sellPrice);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 0;
  const priceLabel = min === max ? formatRupiah(min) : `${formatRupiah(min)} – ${formatRupiah(max)}`;

  return (
    <>
      <tr
        className="cursor-pointer transition hover:bg-subtle/60"
        onClick={onToggle}
      >
        <td className="px-4 py-3">
          <div className="flex items-center gap-2">
            <Chevron open={open} />
            <div className="min-w-0">
              <p className="font-medium">{product.name}</p>
              <p className="text-xs text-ink-faint">
                {product.variants.length} varian · {product.unit}
              </p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-ink-muted">{product.categoryName ?? "—"}</td>
        <td className="px-4 py-3 text-right tabular-nums">{priceLabel}</td>
        <td className="px-4 py-3 text-right">
          <StockBadge qty={totalStock} unit={product.unit} />
        </td>
        <td className="px-4 py-3 text-right">
          {canManage ? (
            <div className="flex justify-end gap-1.5">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onManageUnits();
                }}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Satuan
                {product.units.length > 1 && (
                  <span className="ml-1 tabular-nums text-ink-faint">({product.units.length})</span>
                )}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onAddVariant();
                }}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                + Varian
              </button>
            </div>
          ) : (
            <span className="text-xs text-ink-faint">—</span>
          )}
        </td>
      </tr>

      {open &&
        product.variants.map((v) => (
          <tr key={v.id} className="bg-subtle/40">
            <td className="px-4 py-2.5 pl-11">
              <p className={`font-medium ${v.isActive ? "" : "text-ink-faint line-through"}`}>
                {v.variantName}
                {!v.isActive && (
                  <span className="ml-2 rounded bg-ink-faint/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase not-italic text-ink-muted no-underline">
                    nonaktif
                  </span>
                )}
              </p>
              <p className="text-xs text-ink-faint tabular-nums">
                {v.sku ?? "—"}
                {v.barcode ? ` · ${v.barcode}` : ""}
              </p>
            </td>
            <td className="px-4 py-2.5 text-xs text-ink-faint">varian</td>
            <td className="px-4 py-2.5 text-right tabular-nums">
              {formatRupiah(v.sellPrice)}
            </td>
            <td className="px-4 py-2.5 text-right">
              <StockBadge qty={v.stock} unit={product.unit} />
            </td>
            <td className="px-4 py-2.5 text-right">
              {canManage ? (
                <div className="flex justify-end gap-1.5">
                  <SubAction onClick={() => onAdjust(v)}>Stok</SubAction>
                  <SubAction onClick={() => onEditPrices(v)}>Harga</SubAction>
                  <SubAction onClick={() => onEditVariant(v)}>Ubah</SubAction>
                  <SubAction onClick={() => onDelete(v)} danger>
                    Hapus
                  </SubAction>
                </div>
              ) : (
                <span className="text-xs text-ink-faint">—</span>
              )}
            </td>
          </tr>
        ))}
    </>
  );
}

function SubAction({
  children,
  onClick,
  danger = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
        danger
          ? "border-line text-ink-muted hover:border-red-500 hover:text-red-600"
          : "border-line text-ink-muted hover:border-brand-500 hover:text-brand-600"
      }`}
    >
      {children}
    </button>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 text-ink-faint transition-transform ${open ? "rotate-90" : ""}`}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

// ---- Dialog: tambah produk (produk + varian pertama) ----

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
      subtitle="Produk baru + varian pertamanya"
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
        <p className="text-xs text-ink-faint">
          Tambah varian lain (ukuran/warna/kemasan) lewat tombol “+ Varian” pada produk.
        </p>
      </div>
    </Modal>
  );
}

// ---- Dialog: tambah / ubah varian ----

function VariantDialog({
  product,
  variant,
  onClose,
  onSaved,
  onError,
}: {
  product: ProductWithVariants;
  variant?: VariantRow;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const isEdit = !!variant;
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    name: variant?.variantName ?? "",
    sku: variant?.sku ?? "",
    barcode: variant?.barcode ?? "",
    costPrice: variant ? String(variant.costPrice) : "",
    sellPrice: variant ? String(variant.sellPrice) : "",
    openingStock: "",
  });
  const [isActive, setIsActive] = useState(variant?.isActive ?? true);

  const set = (k: keyof typeof form) => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      if (isEdit && variant) {
        await repo.updateVariant({
          id: variant.id,
          name: form.name,
          sku: form.sku.trim() || null,
          barcode: form.barcode.trim() || null,
          costPrice: Number(form.costPrice) || 0,
          sellPrice: Number(form.sellPrice) || 0,
          isActive,
        });
      } else {
        await repo.createVariant(product.id, {
          name: form.name,
          sku: form.sku || undefined,
          barcode: form.barcode || undefined,
          costPrice: Number(form.costPrice) || 0,
          sellPrice: Number(form.sellPrice) || 0,
          openingStock: Number(form.openingStock) || 0,
        });
      }
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan varian");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title={isEdit ? "Ubah Varian" : "Tambah Varian"}
      subtitle={product.name}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      busy={pending}
      footer={
        <ModalFooter
          pending={pending}
          onClose={onClose}
          label={isEdit ? "Simpan Perubahan" : "Tambah Varian"}
        />
      }
    >
      <div className="space-y-3">
        <Field label="Nama varian *">
          <Input
            value={form.name}
            onChange={set("name")}
            placeholder="mis. Default / Merah / 600ml"
            autoFocus
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="SKU">
            <Input value={form.sku} onChange={set("sku")} />
          </Field>
          <Field label="Barcode">
            <Input value={form.barcode} onChange={set("barcode")} inputMode="numeric" />
          </Field>
        </div>
        <div className={`grid gap-3 ${isEdit ? "grid-cols-2" : "grid-cols-3"}`}>
          <Field label="Harga beli">
            <Input value={form.costPrice} onChange={set("costPrice")} inputMode="numeric" />
          </Field>
          <Field label="Harga jual *">
            <Input value={form.sellPrice} onChange={set("sellPrice")} inputMode="numeric" required />
          </Field>
          {!isEdit && (
            <Field label="Stok awal">
              <Input value={form.openingStock} onChange={set("openingStock")} inputMode="numeric" />
            </Field>
          )}
        </div>
        {isEdit && (
          <label className="flex cursor-pointer items-center gap-3 rounded-lg py-1.5 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="sr-only"
            />
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                isActive ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card"
              }`}
            >
              {isActive && <CheckIcon />}
            </span>
            Varian aktif (bisa dijual)
          </label>
        )}
      </div>
    </Modal>
  );
}

// ---- Dialog: sesuaikan stok varian (opname) ----

function AdjustStockDialog({
  variant,
  onClose,
  onSaved,
  onError,
}: {
  variant: VariantRow;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [pending, setPending] = useState(false);
  const [target, setTarget] = useState(String(variant.stock));
  const [note, setNote] = useState("");

  const delta = (Number(target) || 0) - variant.stock;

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
      await repo.adjustVariantStock(variant.id, delta, note || "Opname");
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
      subtitle={`${variant.productName} · ${variant.variantName}`}
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      footer={<ModalFooter pending={pending} onClose={onClose} label="Simpan Penyesuaian" />}
    >
      <div className="space-y-3">
        <p className="text-sm">
          Stok sekarang:{" "}
          <b className="tabular-nums">
            {variant.stock} {variant.unit}
          </b>
        </p>
        <Field label={`Stok fisik sebenarnya (${variant.unit})`}>
          <Input value={target} onChange={setTarget} inputMode="numeric" autoFocus />
        </Field>
        {delta !== 0 && (
          <p className={`text-sm font-medium ${delta > 0 ? "text-emerald-600" : "text-red-600"}`}>
            Mutasi: {delta > 0 ? "+" : ""}
            {delta} {variant.unit}
          </p>
        )}
        <Field label="Catatan (opsional)">
          <Input value={note} onChange={setNote} placeholder="mis. hasil opname bulanan" />
        </Field>
      </div>
    </Modal>
  );
}

// ---- Dialog: hapus varian ----

function DeleteVariantDialog({
  variant,
  onClose,
  onSaved,
  onError,
}: {
  variant: VariantRow;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.deleteVariant(variant.id);
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menghapus varian");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title="Hapus Varian"
      subtitle={`${variant.productName} · ${variant.variantName}`}
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            {pending ? "Menghapus…" : "Hapus Varian"}
          </button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">
        Yakin menghapus varian <b className="text-ink">{variant.variantName}</b>? Riwayat
        stok varian ini ikut terhapus. Tindakan ini tidak dapat dibatalkan.
      </p>
    </Modal>
  );
}

// ---- Dialog: satuan & konversi ----

function UnitsDialog({
  product,
  onClose,
  onChanged,
  onError,
}: {
  product: ProductWithVariants;
  onClose: () => void;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [units, setUnits] = useState<ProductUnit[]>(product.units);
  const [name, setName] = useState("");
  const [factor, setFactor] = useState("");
  const [pending, setPending] = useState(false);

  const base = units.find((u) => u.isBase);
  const baseName = base?.name ?? product.unit;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const f = Math.round(Number(factor) || 0);
      const id = await repo.addProductUnit(product.id, { name: name.trim(), factor: f });
      setUnits((prev) => [...prev, { id, name: name.trim(), factor: f, isBase: false }]);
      setName("");
      setFactor("");
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menambah satuan");
    } finally {
      setPending(false);
    }
  }

  async function remove(u: ProductUnit) {
    onError(null);
    try {
      const repo = await getRepo();
      await repo.deleteProductUnit(u.id);
      setUnits((prev) => prev.filter((x) => x.id !== u.id));
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menghapus satuan");
    }
  }

  return (
    <Modal
      title="Satuan & Konversi"
      subtitle={product.name}
      onClose={onClose}
      size="lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
        >
          Selesai
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-ink-faint">
          Satuan <b className="text-ink-muted">dasar</b> adalah tempat stok dihitung. Faktor =
          berapa <b className="text-ink-muted">{baseName}</b> untuk 1 satuan tersebut (mis. 1
          karton = 24 {baseName}).
        </p>

        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {units.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{u.name}</span>{" "}
                {u.isBase ? (
                  <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                    dasar
                  </span>
                ) : (
                  <span className="text-xs text-ink-faint tabular-nums">
                    = {u.factor} {baseName}
                  </span>
                )}
              </div>
              {!u.isBase && (
                <button
                  type="button"
                  onClick={() => remove(u)}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted transition hover:border-red-500 hover:text-red-600"
                >
                  Hapus
                </button>
              )}
            </li>
          ))}
        </ul>

        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Satuan baru">
              <Input value={name} onChange={setName} placeholder="mis. karton" required />
            </Field>
          </div>
          <div className="w-28">
            <Field label={`Isi (${baseName})`}>
              <Input value={factor} onChange={setFactor} inputMode="numeric" placeholder="24" required />
            </Field>
          </div>
          <button
            type="submit"
            disabled={pending}
            className="h-[42px] shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            Tambah
          </button>
        </form>
      </div>
    </Modal>
  );
}

// ---- Dialog: kelola grup harga (tingkat pelanggan) ----

function GroupsDialog({
  groups,
  onClose,
  onChanged,
  onError,
}: {
  groups: CustomerGroup[];
  onClose: () => void;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [list, setList] = useState<CustomerGroup[]>(groups);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const id = await repo.createCustomerGroup(name.trim());
      setList((prev) => [...prev, { id, name: name.trim(), isDefault: false, isActive: true }]);
      setName("");
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menambah grup");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title="Grup Harga"
      subtitle="Tingkat harga pelanggan (eceran / grosir / reseller)"
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
        >
          Selesai
        </button>
      }
    >
      <div className="space-y-3">
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {list.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <span className="font-medium">{g.name}</span>
              {g.isDefault && (
                <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                  default
                </span>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Grup baru">
              <Input value={name} onChange={setName} placeholder="mis. Grosir" required />
            </Field>
          </div>
          <button
            type="submit"
            disabled={pending}
            className="h-[42px] shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            Tambah
          </button>
        </form>
      </div>
    </Modal>
  );
}

// ---- Dialog: harga grosir per (grup × satuan) ----

function PriceDialog({
  product,
  variant,
  groups,
  onClose,
  onSaved,
  onError,
}: {
  product: ProductWithVariants;
  variant: VariantRow;
  groups: CustomerGroup[];
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const units =
    product.units.length > 0
      ? product.units
      : [{ id: "base", name: product.unit, factor: 1, isBase: true }];
  const [pending, setPending] = useState(false);
  // Nilai input per sel "groupId|unitName" (string kosong = pakai harga dasar).
  const [cells, setCells] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const o of variant.prices) init[`${o.groupId}|${o.unitName}`] = String(o.price);
    return init;
  });

  const key = (g: string, u: string) => `${g}|${u}`;
  const fallback = (factor: number) => variant.sellPrice * factor;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const prices: { groupId: string; unitName: string; price: number }[] = [];
      for (const g of groups) {
        for (const u of units) {
          const raw = cells[key(g.id, u.name)];
          if (raw === undefined || raw.trim() === "") continue;
          const price = Math.round(Number(raw) || 0);
          if (price > 0) prices.push({ groupId: g.id, unitName: u.name, price });
        }
      }
      await repo.setVariantPrices(variant.id, prices);
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan harga");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title="Harga & Grosir"
      subtitle={`${variant.productName} · ${variant.variantName}`}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      busy={pending}
      footer={<ModalFooter pending={pending} onClose={onClose} label="Simpan Harga" />}
    >
      <div className="space-y-3">
        <p className="text-xs text-ink-faint">
          Kosongkan sel untuk memakai harga dasar (harga retail × isi satuan). Isi untuk
          menetapkan harga khusus per tingkat harga &amp; satuan (mis. harga karton grosir).
        </p>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-3 py-2 font-semibold">Satuan</th>
                {groups.map((g) => (
                  <th key={g.id} className="px-3 py-2 text-right font-semibold">
                    {g.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {units.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2">
                    <p className="font-medium">{u.name}</p>
                    {u.factor > 1 && (
                      <p className="text-xs text-ink-faint tabular-nums">
                        = {u.factor} {product.unit}
                      </p>
                    )}
                  </td>
                  {groups.map((g) => (
                    <td key={g.id} className="px-3 py-2">
                      <input
                        value={cells[key(g.id, u.name)] ?? ""}
                        onChange={(e) =>
                          setCells((prev) => ({ ...prev, [key(g.id, u.name)]: e.target.value }))
                        }
                        inputMode="numeric"
                        placeholder={String(fallback(u.factor))}
                        className="h-9 w-28 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
