import { useEffect, useMemo, useRef, useState } from "react";
import { formatRupiah } from "@/domain/format";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { getRepo } from "@/data/repo";
import type {
  Barcode,
  Category,
  CustomerGroup,
  ProductUnit,
  ProductWithVariants,
  StockLedgerRow,
  VariantRow,
} from "@/domain/types";
import { useAuth } from "@/app/auth";
import { downloadText, toCSV } from "@/domain/csv";
import { Field, Input, Modal, ModalFooter, Pagination, StockBadge, ErrorState } from "@/components";
import { ProductImportDialog } from "./ProductImportDialog";
import { ProductForm } from "./ProductForm";
import { LabelPrintView } from "./LabelPrintView";

/** Alasan baku penyesuaian stok (untuk pelacakan susut). */
const ADJUST_REASONS = [
  "Penyesuaian umum",
  "Barang rusak",
  "Hilang / selisih",
  "Kadaluarsa",
  "Terpakai internal",
  "Koreksi tambah",
];

export function ProdukPage() {
  const { can } = useAuth();
  const canManage = can("produk.manage");
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const r = await getRepo();
    const [catalog, groups, categoryList] = await Promise.all([
      r.listCatalog(),
      r.listCustomerGroups(),
      r.listCategories(),
    ]);
    return { catalog, groups, categoryList };
  });
  const products = data?.catalog ?? [];
  const groups = data?.groups ?? [];
  const categoryList = data?.categoryList ?? [];

  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [printingLabels, setPrintingLabels] = useState(false);
  const [editProductFor, setEditProductFor] = useState<ProductWithVariants | null>(null);
  const [showGroups, setShowGroups] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [variantFor, setVariantFor] = useState<{
    product: ProductWithVariants;
    variant?: VariantRow;
  } | null>(null);
  const [adjustFor, setAdjustFor] = useState<VariantRow | null>(null);
  const [barcodeFor, setBarcodeFor] = useState<VariantRow | null>(null);
  const [detailFor, setDetailFor] = useState<ProductWithVariants | null>(null);
  const [deleteFor, setDeleteFor] = useState<VariantRow | null>(null);
  const [unitsFor, setUnitsFor] = useState<ProductWithVariants | null>(null);
  const [priceFor, setPriceFor] = useState<{ product: ProductWithVariants; variant: VariantRow } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const searching = query.trim().length > 0;

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.categoryName) set.add(p.categoryName);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && (p.categoryName ?? "") !== categoryFilter) return false;
      if (statusFilter === "active" && !p.isActive) return false;
      if (statusFilter === "inactive" && p.isActive) return false;
      if (!q) return true;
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
  }, [products, query, categoryFilter, statusFilter]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, `${query}|${categoryFilter}|${statusFilter}`, 10);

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

  // Ekspor daftar (mengikuti filter aktif) → CSV per varian, siap dibuka di Excel.
  function exportCsv() {
    const header = [
      "nama",
      "varian",
      "kategori",
      "sku",
      "barcode",
      "satuan",
      "harga_beli",
      "harga_jual",
      "stok",
      "stok_min",
      "status",
    ];
    const out: (string | number)[][] = [header];
    for (const p of filtered) {
      for (const v of p.variants) {
        out.push([
          p.name,
          v.variantName,
          p.categoryName ?? "",
          v.sku ?? "",
          v.barcode ?? "",
          p.unit,
          v.costPrice,
          v.sellPrice,
          v.stock,
          v.minStock,
          v.isActive ? "aktif" : "nonaktif",
        ]);
      }
    }
    const ts = new Date().toISOString().slice(0, 10);
    downloadText(`produk-${ts}.csv`, toCSV(out));
  }

  // Form detail (buat produk) menggantikan daftar saat aktif.
  if (adding) {
    return (
      <ProductForm
        categories={categoryList}
        onCancel={() => setAdding(false)}
        onSaved={() => {
          setAdding(false);
          reload();
        }}
      />
    );
  }

  // Cetak label (halaman penuh agar area cetak bersih).
  if (printingLabels) {
    return <LabelPrintView products={products} onClose={() => setPrintingLabels(false)} />;
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Produk &amp; Stok</h1>
        <p className="text-sm text-ink-muted">
          {products.length} produk · {variantCount} varian · harga &amp; stok real-time
        </p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama / varian / SKU / barcode / kategori…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter kategori"
            className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="all">Semua kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label="Filter status produk"
            className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            Nilai stok (modal):{" "}
            <b className="tabular-nums text-ink">{formatRupiah(totalStockValue)}</b>
          </p>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={exportCsv}
                className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Ekspor
              </button>
              <button
                onClick={() => {
                  setShowImport(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Impor
              </button>
              <button
                onClick={() => {
                  setPrintingLabels(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Label
              </button>
              <button
                onClick={() => {
                  setShowCategories(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
              >
                Kategori
              </button>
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
                  setQuickAdd(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-700 transition hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950 dark:text-brand-200"
              >
                Tambah Cepat
              </button>
              <button
                onClick={() => {
                  setAdding(true);
                  setError(null);
                }}
                className="shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
              >
                + Tambah Produk
              </button>
            </div>
          )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="px-4 py-3 font-semibold">Produk / Varian</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 text-right font-semibold">Harga Jual</th>
                <th className="px-4 py-3 text-right font-semibold">Stok</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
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
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada produk cocok.
                  </td>
                </tr>
              ) : (
                pageRows.map((p) => {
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
                      onDetail={() => {
                        setDetailFor(p);
                        setError(null);
                      }}
                      onEditProduct={() => {
                        setEditProductFor(p);
                        setError(null);
                      }}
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
                      onManageBarcodes={(v) => {
                        setBarcodeFor(v);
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

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          unit="produk"
        />
      </div>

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

      {barcodeFor && (
        <BarcodeDialog variant={barcodeFor} onClose={() => setBarcodeFor(null)} onChanged={reload} />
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

      {editProductFor && (
        <EditProductDialog
          product={editProductFor}
          categories={categoryList}
          onClose={() => setEditProductFor(null)}
          onSaved={() => {
            setEditProductFor(null);
            reload();
          }}
          onError={setError}
        />
      )}

      {showCategories && (
        <CategoriesDialog
          categories={categoryList}
          onClose={() => setShowCategories(false)}
          onChanged={reload}
          onError={setError}
        />
      )}

      {showImport && (
        <ProductImportDialog onClose={() => setShowImport(false)} onDone={reload} />
      )}

      {quickAdd && <QuickAddDialog onClose={() => setQuickAdd(false)} onChanged={reload} />}

      {detailFor && (
        <ProductDetailDialog product={detailFor} onClose={() => setDetailFor(null)} />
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
  onDetail,
  onEditProduct,
  onAddVariant,
  onManageUnits,
  onEditVariant,
  onAdjust,
  onManageBarcodes,
  onEditPrices,
  onDelete,
}: {
  product: ProductWithVariants;
  open: boolean;
  totalStock: number;
  canManage: boolean;
  onToggle: () => void;
  onDetail: () => void;
  onEditProduct: () => void;
  onAddVariant: () => void;
  onManageUnits: () => void;
  onEditVariant: (v: VariantRow) => void;
  onAdjust: (v: VariantRow) => void;
  onManageBarcodes: (v: VariantRow) => void;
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
              <p className="flex items-center gap-2 font-medium">
                {product.name}
                {!product.isActive && (
                  <span className="rounded bg-ink-faint/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                    nonaktif
                  </span>
                )}
              </p>
              <p className="text-xs text-ink-faint">
                {product.variants.length} varian · {product.unit}
              </p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-ink-muted">{product.categoryName ?? "–"}</td>
        <td className="px-4 py-3 text-right tabular-nums">{priceLabel}</td>
        <td className="px-4 py-3 text-right">
          <StockBadge qty={totalStock} unit={product.unit} />
        </td>
        <td className="px-4 py-3 text-right">
          <div className="flex justify-end gap-1.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDetail();
              }}
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
            >
              Detail
            </button>
            {canManage && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditProduct();
                  }}
                  className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
                >
                  Ubah
                </button>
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
              </>
            )}
          </div>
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
                {v.sku ?? "–"}
                {v.barcode ? ` · ${v.barcode}` : ""}
                {` · min ${v.minStock}`}
              </p>
            </td>
            <td className="px-4 py-2.5 text-xs text-ink-faint">varian</td>
            <td className="px-4 py-2.5 text-right tabular-nums">
              {formatRupiah(v.sellPrice)}
            </td>
            <td className="px-4 py-2.5 text-right">
              <StockBadge qty={v.stock} unit={product.unit} min={v.minStock} />
            </td>
            <td className="px-4 py-2.5 text-right">
              {canManage ? (
                <div className="flex justify-end gap-1.5">
                  <SubAction onClick={() => onAdjust(v)}>Stok</SubAction>
                  <SubAction onClick={() => onEditPrices(v)}>Harga</SubAction>
                  <SubAction onClick={() => onManageBarcodes(v)}>Barcode</SubAction>
                  <SubAction onClick={() => onEditVariant(v)}>Ubah</SubAction>
                  <SubAction onClick={() => onDelete(v)} danger>
                    Hapus
                  </SubAction>
                </div>
              ) : (
                <span className="text-xs text-ink-faint">–</span>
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
    taxPct: variant ? String(Math.round(variant.taxRate * 10000) / 100) : "",
    openingStock: "",
    minStock: variant ? String(variant.minStock) : "5",
  });
  const [isActive, setIsActive] = useState(variant?.isActive ?? true);

  useEffect(() => {
    if (isEdit) return;
    let alive = true;
    getRepo()
      .then((r) => r.getTaxPrefs())
      .then((tp) => {
        if (alive && tp.enabled && tp.defaultRatePct > 0) {
          setForm((f) => (f.taxPct === "" ? { ...f, taxPct: String(tp.defaultRatePct) } : f));
        }
      })
      .catch(() => {
        /* abaikan */
      });
    return () => {
      alive = false;
    };
  }, [isEdit]);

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
          costPrice: Number(form.costPrice) || 0,
          sellPrice: Number(form.sellPrice) || 0,
          taxRate: Math.min(1, Math.max(0, (Number(form.taxPct) || 0) / 100)),
          isActive,
          minStock: Number(form.minStock) || 0,
        });
      } else {
        await repo.createVariant(product.id, {
          name: form.name,
          sku: form.sku || undefined,
          barcode: form.barcode || undefined,
          costPrice: Number(form.costPrice) || 0,
          sellPrice: Number(form.sellPrice) || 0,
          taxRate: Math.min(1, Math.max(0, (Number(form.taxPct) || 0) / 100)),
          openingStock: Number(form.openingStock) || 0,
          minStock: form.minStock.trim() === "" ? undefined : Number(form.minStock) || 0,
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
        <div className={`grid gap-3 ${isEdit ? "grid-cols-1" : "grid-cols-2"}`}>
          <Field label="SKU">
            <Input value={form.sku} onChange={set("sku")} />
          </Field>
          {!isEdit && (
            <Field label="Barcode">
              <Input value={form.barcode} onChange={set("barcode")} inputMode="numeric" />
            </Field>
          )}
        </div>
        {isEdit && (
          <p className="text-xs text-ink-faint">
            Kelola barcode (bisa lebih dari satu) lewat tombol <b>Barcode</b> pada baris varian.
          </p>
        )}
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
        <div className="grid gap-3 grid-cols-2">
          <Field label="Stok minimum (peringatan menipis)">
            <Input value={form.minStock} onChange={set("minStock")} inputMode="numeric" />
          </Field>
          <Field label="Pajak (%)">
            <Input
              value={form.taxPct}
              onChange={(v) => set("taxPct")(v.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
        </div>
        {isEdit && (
          <label className="flex cursor-pointer items-center gap-3 rounded-lg py-1.5 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="peer sr-only"
            />
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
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
  const [reason, setReason] = useState(ADJUST_REASONS[0]);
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
      await repo.adjustVariantStock(variant.id, delta, note || undefined, reason);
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
        <Field label="Alasan">
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            {ADJUST_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Catatan (opsional)">
          <Input value={note} onChange={setNote} placeholder="mis. rusak saat bongkar muat" />
        </Field>
      </div>
    </Modal>
  );
}

// ---- Dialog: detail produk (drill-down) ----

const MOVE_LABEL: Record<string, string> = {
  SALE: "Penjualan",
  PURCHASE: "Pembelian",
  ADJUSTMENT: "Penyesuaian",
  RETURN: "Retur",
  OPNAME: "Opname / Awal",
  TRANSFER: "Transfer",
};

function fmtMoveAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ProductDetailDialog({
  product,
  onClose,
}: {
  product: ProductWithVariants;
  onClose: () => void;
}) {
  const [ledger, setLedger] = useState<StockLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.listProductLedger(product.id, 100))
      .then((rows) => {
        if (alive) {
          setLedger(rows);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [product.id]);

  const totalStock = product.variants.reduce((s, v) => s + v.stock, 0);
  const modal = product.variants.reduce((s, v) => s + v.costPrice * Math.max(0, v.stock), 0);
  const low = product.variants.filter((v) => v.isActive && v.stock <= v.minStock).length;

  return (
    <Modal
      title={product.name}
      subtitle={`${product.categoryName ?? "Tanpa kategori"} · ${product.unit}${
        product.isActive ? "" : " · nonaktif"
      }`}
      onClose={onClose}
      size="lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
        >
          Tutup
        </button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Total stok" value={`${totalStock} ${product.unit}`} />
          <Stat label="Nilai modal" value={formatRupiah(modal)} />
          <Stat
            label="Varian"
            value={`${product.variants.length}${low ? ` · ${low} menipis` : ""}`}
          />
        </div>

        <div>
          <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-muted">Varian</h3>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-muted">
                  <th className="px-3 py-2 font-semibold">Varian</th>
                  <th className="px-3 py-2 text-right font-semibold">Stok</th>
                  <th className="px-3 py-2 text-right font-semibold">HPP</th>
                  <th className="px-3 py-2 text-right font-semibold">Jual</th>
                  <th className="px-3 py-2 text-right font-semibold">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {product.variants.map((v) => {
                  const margin = v.sellPrice > 0 ? ((v.sellPrice - v.costPrice) / v.sellPrice) * 100 : 0;
                  return (
                    <tr key={v.id}>
                      <td className="px-3 py-2 font-medium">
                        {v.variantName}
                        {!v.isActive && (
                          <span className="ml-1.5 text-[10px] font-semibold uppercase text-ink-faint">
                            (nonaktif)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <StockBadge qty={v.stock} unit={product.unit} min={v.minStock} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                        {formatRupiah(v.costPrice)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatRupiah(v.sellPrice)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                        {Math.round(margin)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-muted">
            Riwayat mutasi (100 terakhir)
          </h3>
          <div className="max-h-[38vh] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-line text-left text-xs text-ink-muted">
                  <th className="px-3 py-2 font-semibold">Waktu</th>
                  <th className="px-3 py-2 font-semibold">Varian</th>
                  <th className="px-3 py-2 font-semibold">Jenis</th>
                  <th className="px-3 py-2 text-right font-semibold">Mutasi</th>
                  <th className="px-3 py-2 font-semibold">Ref</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-ink-faint">
                      Memuat…
                    </td>
                  </tr>
                ) : ledger.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-ink-faint">
                      Belum ada pergerakan stok.
                    </td>
                  </tr>
                ) : (
                  ledger.map((m) => (
                    <tr key={m.id}>
                      <td className="whitespace-nowrap px-3 py-1.5 text-ink-muted tabular-nums">
                        {fmtMoveAt(m.at)}
                      </td>
                      <td className="px-3 py-1.5">
                        {m.variantName && m.variantName !== "–" ? m.variantName : "–"}
                      </td>
                      <td className="px-3 py-1.5 text-ink-muted">{MOVE_LABEL[m.type] ?? m.type}</td>
                      <td
                        className={`px-3 py-1.5 text-right font-semibold tabular-nums ${
                          m.qty < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {m.qty > 0 ? "+" : ""}
                        {m.qty}
                      </td>
                      <td className="px-3 py-1.5 text-ink-faint">{m.ref ?? "–"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-subtle/40 p-3">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p className="mt-0.5 text-base font-bold tabular-nums">{value}</p>
    </div>
  );
}

// ---- Dialog: barcode ganda per varian ----

function BarcodeDialog({
  variant,
  onClose,
  onChanged,
}: {
  variant: VariantRow;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [list, setList] = useState<Barcode[]>([]);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.listVariantBarcodes(variant.id))
      .then((bs) => {
        if (alive) {
          setList(bs);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [variant.id]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const c = code.trim();
    if (!c) return;
    setPending(true);
    try {
      const repo = await getRepo();
      const id = await repo.addVariantBarcode(variant.id, c);
      setList((prev) =>
        [...prev, { id, code: c, productId: variant.productId, variantId: variant.id }].sort((a, b) =>
          a.code.localeCompare(b.code),
        ),
      );
      setCode("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menambah barcode");
    } finally {
      setPending(false);
    }
  }

  async function remove(b: Barcode) {
    setError(null);
    try {
      const repo = await getRepo();
      await repo.removeVariantBarcode(b.id);
      setList((prev) => prev.filter((x) => x.id !== b.id));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus barcode");
    }
  }

  return (
    <Modal
      title="Barcode"
      subtitle={`${variant.productName} · ${variant.variantName}`}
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
        <p className="text-xs text-ink-faint">
          Satu varian bisa punya beberapa barcode (mis. kemasan / supplier berbeda). Scan salah
          satunya akan menemukan varian ini.
        </p>
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {loading ? (
            <li className="px-3 py-3 text-sm text-ink-faint">Memuat…</li>
          ) : list.length === 0 ? (
            <li className="px-3 py-3 text-sm text-ink-faint">Belum ada barcode.</li>
          ) : (
            list.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="font-mono tabular-nums">{b.code}</span>
                <button
                  type="button"
                  onClick={() => remove(b)}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted transition hover:border-red-500 hover:text-red-600"
                >
                  Hapus
                </button>
              </li>
            ))
          )}
        </ul>
        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Tambah barcode">
              <Input value={code} onChange={setCode} inputMode="numeric" placeholder="scan / ketik" />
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
        {error && (
          <p className="rounded-lg bg-red-50 px-4 py-2 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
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
        Hapus varian <b className="text-ink">{variant.variantName}</b>? Bila varian pernah
        dipakai (terjual / ada pergerakan stok), varian akan <b className="text-ink">diarsipkan</b>{" "}
        (disembunyikan, riwayat tetap tersimpan). Bila belum pernah dipakai, akan dihapus permanen.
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

/** Satu tingkat harga grosir per kuantitas (input mentah sebagai string). */
type GrosirTier = { groupId: string; unitName: string; minQty: string; price: string };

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
  // Nilai input per sel "groupId|unitName" (harga dasar/eceran, minQty 1).
  const [cells, setCells] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const o of variant.prices)
      if ((o.minQty ?? 1) === 1) init[`${o.groupId}|${o.unitName}`] = String(o.price);
    return init;
  });
  // Tingkat grosir per kuantitas (minQty > 1).
  const [tiers, setTiers] = useState<GrosirTier[]>(() =>
    variant.prices
      .filter((o) => (o.minQty ?? 1) > 1)
      .map((o) => ({
        groupId: o.groupId,
        unitName: o.unitName,
        minQty: String(o.minQty),
        price: String(o.price),
      })),
  );

  const key = (g: string, u: string) => `${g}|${u}`;
  const fallback = (factor: number) => variant.sellPrice * factor;
  const addTier = () =>
    setTiers((prev) => [
      ...prev,
      { groupId: groups[0]?.id ?? "", unitName: units[0]?.name ?? "", minQty: "", price: "" },
    ]);
  const setTier = (i: number, patch: Partial<GrosirTier>) =>
    setTiers((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const prices: { groupId: string; unitName: string; minQty: number; price: number }[] = [];
      for (const g of groups) {
        for (const u of units) {
          const raw = cells[key(g.id, u.name)];
          if (raw === undefined || raw.trim() === "") continue;
          const price = Math.round(Number(raw) || 0);
          if (price > 0) prices.push({ groupId: g.id, unitName: u.name, minQty: 1, price });
        }
      }
      for (const t of tiers) {
        const minQty = Math.round(Number(t.minQty) || 0);
        const price = Math.round(Number(t.price) || 0);
        if (minQty < 2 || price <= 0 || !t.groupId || !t.unitName) continue;
        prices.push({ groupId: t.groupId, unitName: t.unitName, minQty, price });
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
              <tr className="border-b border-line text-left text-xs text-ink-muted">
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

        {/* Harga grosir per kuantitas (qty-break) */}
        <div className="rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">Harga grosir per kuantitas</p>
          <p className="mb-2 text-xs text-ink-faint">
            Harga khusus bila beli minimal sekian (mis. ≥ 12 pcs lebih murah). Berlaku otomatis di
            Kasir saat qty tercapai.
          </p>
          <div className="space-y-2">
            {tiers.map((t, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <select
                  value={t.groupId}
                  onChange={(e) => setTier(i, { groupId: e.target.value })}
                  aria-label="Grup harga"
                  className="h-9 rounded-lg border border-line bg-subtle px-2 text-sm outline-none focus:border-brand-500 focus:bg-card"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={t.unitName}
                  onChange={(e) => setTier(i, { unitName: e.target.value })}
                  aria-label="Satuan"
                  className="h-9 rounded-lg border border-line bg-subtle px-2 text-sm outline-none focus:border-brand-500 focus:bg-card"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.name}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-ink-muted">min</span>
                <input
                  value={t.minQty}
                  onChange={(e) => setTier(i, { minQty: e.target.value.replace(/[^\d]/g, "") })}
                  inputMode="numeric"
                  placeholder="12"
                  aria-label="Min qty"
                  className="h-9 w-16 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                />
                <input
                  value={t.price}
                  onChange={(e) => setTier(i, { price: e.target.value.replace(/[^\d]/g, "") })}
                  inputMode="numeric"
                  placeholder="harga"
                  aria-label="Harga"
                  className="h-9 w-28 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                />
                <button
                  type="button"
                  onClick={() => setTiers((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label="Hapus tingkat"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addTier}
            className="mt-2 text-sm font-medium text-brand-600 transition hover:underline dark:text-brand-400"
          >
            + Tambah tingkat grosir
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---- Dialog: ubah produk induk (nama, kategori, satuan, status) ----

function EditProductDialog({
  product,
  categories,
  onClose,
  onSaved,
  onError,
}: {
  product: ProductWithVariants;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(product.name);
  const [categoryId, setCategoryId] = useState(product.categoryId ?? "");
  const [unit, setUnit] = useState(product.unit);
  const [isActive, setIsActive] = useState(product.isActive);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.updateProduct({
        id: product.id,
        name,
        categoryId: categoryId || null,
        unit,
        isActive,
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
      title="Ubah Produk"
      subtitle={product.name}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      busy={pending}
      footer={<ModalFooter pending={pending} onClose={onClose} label="Simpan Perubahan" />}
    >
      <div className="space-y-3">
        <Field label="Nama produk *">
          <Input value={name} onChange={setName} autoFocus required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kategori">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              <option value="">Tanpa kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Satuan dasar">
            <Input value={unit} onChange={setUnit} placeholder="pcs" />
          </Field>
        </div>
        <p className="text-xs text-ink-faint">
          Mengubah satuan dasar hanya mengganti labelnya; stok tetap dihitung dalam satuan ini.
          Kelola daftar kategori lewat tombol “Kategori”.
        </p>
        <label className="flex cursor-pointer items-center gap-3 rounded-lg py-1.5 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="peer sr-only"
          />
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
              isActive ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card"
            }`}
          >
            {isActive && <CheckIcon />}
          </span>
          Produk aktif (tampil di kasir)
        </label>
      </div>
    </Modal>
  );
}

// ---- Dialog: kelola kategori (entitas terkelola) ----

function CategoriesDialog({
  categories,
  onClose,
  onChanged,
  onError,
}: {
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [list, setList] = useState<Category[]>(categories);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [pending, setPending] = useState(false);

  const sortByName = (arr: Category[]) =>
    [...arr].sort((a, b) => a.name.localeCompare(b.name));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    const n = name.trim();
    if (!n) return;
    setPending(true);
    try {
      const repo = await getRepo();
      const id = await repo.createCategory(n);
      setList((prev) =>
        prev.some((c) => c.id === id) ? prev : sortByName([...prev, { id, name: n }]),
      );
      setName("");
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menambah kategori");
    } finally {
      setPending(false);
    }
  }

  async function saveRename() {
    if (!editing) return;
    onError(null);
    try {
      const repo = await getRepo();
      await repo.updateCategory(editing.id, editing.name);
      setList((prev) =>
        sortByName(
          prev.map((c) => (c.id === editing.id ? { ...c, name: editing.name.trim() } : c)),
        ),
      );
      setEditing(null);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal mengubah kategori");
    }
  }

  async function remove(c: Category) {
    onError(null);
    if (!window.confirm(`Hapus kategori "${c.name}"? Produk terkait menjadi tanpa kategori.`))
      return;
    try {
      const repo = await getRepo();
      await repo.deleteCategory(c.id);
      setList((prev) => prev.filter((x) => x.id !== c.id));
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menghapus kategori");
    }
  }

  return (
    <Modal
      title="Kategori"
      subtitle="Kelompok produk (dapat diubah & dihapus)"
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
          {list.length === 0 ? (
            <li className="px-3 py-3 text-sm text-ink-faint">Belum ada kategori.</li>
          ) : (
            list.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                {editing?.id === c.id ? (
                  <>
                    <input
                      value={editing.name}
                      onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                      autoFocus
                      className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
                    />
                    <button
                      type="button"
                      onClick={saveRename}
                      className="shrink-0 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-xs"
                    >
                      Batal
                    </button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                    <button
                      type="button"
                      onClick={() => setEditing({ id: c.id, name: c.name })}
                      className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted transition hover:border-brand-500 hover:text-brand-600"
                    >
                      Ubah
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(c)}
                      className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted transition hover:border-red-500 hover:text-red-600"
                    >
                      Hapus
                    </button>
                  </>
                )}
              </li>
            ))
          )}
        </ul>
        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Kategori baru">
              <Input value={name} onChange={setName} placeholder="mis. Minuman" />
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

/**
 * Tambah Cepat: alur scan untuk input massal. Scan barcode (Enter → fokus nama),
 * isi nama, Enter untuk simpan & lanjut (field bersih + fokus balik ke barcode).
 */
function QuickAddDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void;
  onChanged: () => void;
}) {
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [stock, setStock] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const nm = name.trim();
    if (!nm) {
      setError("Nama produk wajib diisi");
      nameRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.createProduct({
        name: nm,
        unit: "pcs",
        barcode: barcode.trim() || undefined,
        costPrice: 0,
        sellPrice: Number(sellPrice) || 0,
        openingStock: Number(stock) || 0,
        minStock: 5,
      });
      setCount((c) => c + 1);
      setLastAdded(nm);
      setBarcode("");
      setName("");
      setSellPrice("");
      setStock("");
      onChanged();
      barcodeRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menambah produk");
    } finally {
      setPending(false);
    }
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20";

  return (
    <Modal
      title="Tambah Cepat"
      subtitle="Scan barcode, isi nama, Enter untuk simpan & lanjut"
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
            Selesai
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex-1 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            {pending ? "Menyimpan…" : "Simpan & lanjut"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </p>
        )}
        <Field label="Barcode">
          <input
            ref={barcodeRef}
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                nameRef.current?.focus();
              }
            }}
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            placeholder="Scan atau ketik barcode…"
            className={inputCls}
          />
        </Field>
        <Field label="Nama produk *">
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama barang"
            className={inputCls}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Harga jual">
            <Input value={sellPrice} onChange={setSellPrice} inputMode="numeric" placeholder="0" />
          </Field>
          <Field label="Stok awal">
            <Input value={stock} onChange={setStock} inputMode="numeric" placeholder="0" />
          </Field>
        </div>
        {count > 0 && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            {count} produk ditambahkan{lastAdded ? ` · terakhir: ${lastAdded}` : ""}
          </p>
        )}
        <p className="text-xs text-ink-faint">
          Harga/stok bisa dikosongkan dulu (jadi 0), lalu diubah belakangan lewat Ubah produk.
        </p>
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
