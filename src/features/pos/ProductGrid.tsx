import { useMemo, useState } from "react";
import { formatRupiah } from "@/domain/format";
import { resolveUnitPrice } from "@/domain/pricing";
import type { ProductUnit, ProductWithVariants, VariantRow } from "@/domain/types";
import { Modal } from "@/components";

// Palet warna lembut untuk color-coding kategori (membantu kasir menghafal posisi).
const CATEGORY_COLORS = [
  "bg-emerald-500",
  "bg-sky-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-cyan-500",
  "bg-indigo-500",
  "bg-orange-500",
];

/** Warna deterministik berdasarkan nama kategori (sama setiap render). */
function categoryColor(name: string | null): string {
  if (!name) return "bg-ink-faint";
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return CATEGORY_COLORS[Math.abs(h) % CATEGORY_COLORS.length];
}

const ALL = "__all__";

const activeVariants = (p: ProductWithVariants) => p.variants.filter((v) => v.isActive);

/** Satuan yang bisa dipakai; fallback ke satuan dasar bila data kosong. */
function unitsOf(p: ProductWithVariants): ProductUnit[] {
  return p.units.length
    ? p.units
    : [{ id: "base", name: p.unit, factor: 1, isBase: true }];
}

export function ProductGrid({
  products,
  loading,
  query,
  groupId,
  onAdd,
}: {
  products: ProductWithVariants[];
  loading: boolean;
  query: string;
  groupId: string;
  onAdd: (v: VariantRow, unit: ProductUnit) => void;
}) {
  const [category, setCategory] = useState<string>(ALL);
  const [chooser, setChooser] = useState<ProductWithVariants | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.categoryName) set.add(p.categoryName);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive || !p.variants.some((v) => v.isActive)) return false;
      if (category !== ALL && p.categoryName !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.categoryName?.toLowerCase().includes(q) ?? false) ||
        p.variants.some(
          (v) =>
            v.variantName.toLowerCase().includes(q) ||
            (v.sku?.toLowerCase().includes(q) ?? false) ||
            (v.barcode?.toLowerCase().includes(q) ?? false),
        )
      );
    });
  }, [products, category, query]);

  // 1 varian & 1 satuan → langsung tambah; selain itu buka pemilih.
  function pick(p: ProductWithVariants) {
    const act = activeVariants(p);
    const units = unitsOf(p);
    if (act.length === 1 && units.length === 1) onAdd(act[0], units[0]);
    else if (act.length >= 1) setChooser(p);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex shrink-0 gap-2 overflow-x-auto pb-3"
        role="tablist"
        aria-label="Kategori produk"
      >
        <CategoryTab label="Semua" active={category === ALL} onClick={() => setCategory(ALL)} />
        {categories.map((c) => (
          <CategoryTab
            key={c}
            label={c}
            dot={categoryColor(c)}
            active={category === c}
            onClick={() => setCategory(c)}
          />
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="p-8 text-center text-ink-faint">Memuat produk…</p>
        ) : filtered.length === 0 ? (
          <p className="p-8 text-center text-ink-faint">
            {query.trim()
              ? `Tidak ada produk cocok dengan "${query.trim()}".`
              : "Belum ada produk pada kategori ini."}
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(144px,1fr))] gap-3">
            {filtered.map((p) => (
              <ProductCard key={p.id} product={p} groupId={groupId} onPick={() => pick(p)} />
            ))}
          </div>
        )}
      </div>

      {chooser && (
        <ProductChooser
          product={chooser}
          groupId={groupId}
          onPick={(v, u) => {
            onAdd(v, u);
            setChooser(null);
          }}
          onClose={() => setChooser(null)}
        />
      )}
    </div>
  );
}

function CategoryTab({
  label,
  active,
  dot,
  onClick,
}: {
  label: string;
  active: boolean;
  dot?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
        active ? "bg-blue-600 text-white shadow-card" : "bg-subtle text-ink-muted hover:bg-line"
      }`}
    >
      {dot && <span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden="true" />}
      {label}
    </button>
  );
}

function ProductCard({
  product: p,
  groupId,
  onPick,
}: {
  product: ProductWithVariants;
  groupId: string;
  onPick: () => void;
}) {
  const act = activeVariants(p);
  const totalStock = act.reduce((s, v) => s + v.stock, 0);
  const out = totalStock <= 0;
  // Harga tampil = harga satuan dasar pada tingkat harga terpilih.
  const minPrice = act.length
    ? Math.min(...act.map((v) => resolveUnitPrice(v, p.unit, 1, groupId)))
    : 0;
  const multiVariant = act.length > 1;
  const multiUnit = unitsOf(p).length > 1;

  return (
    <button
      type="button"
      disabled={out}
      onClick={onPick}
      title={out ? "Stok habis" : multiVariant || multiUnit ? `Pilih ${p.name}` : `Tambah ${p.name}`}
      className={`relative flex min-h-[112px] flex-col justify-between overflow-hidden rounded-2xl border p-3 text-left transition ${
        out
          ? "cursor-not-allowed border-line bg-subtle opacity-60"
          : "border-line bg-card hover:border-brand-400 hover:shadow-card active:scale-[0.98] active:bg-subtle"
      }`}
    >
      <span
        className={`absolute inset-y-0 left-0 w-1.5 ${categoryColor(p.categoryName)}`}
        aria-hidden="true"
      />
      <div className="pl-1.5">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-ink">{p.name}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1 truncate text-xs text-ink-faint">
          {p.categoryName && <span className="truncate">{p.categoryName}</span>}
          {multiVariant && (
            <span className="shrink-0 rounded bg-subtle px-1.5 py-0.5 font-semibold text-ink-muted">
              {act.length} varian
            </span>
          )}
          {multiUnit && (
            <span className="shrink-0 rounded bg-subtle px-1.5 py-0.5 font-semibold text-ink-muted">
              multi-satuan
            </span>
          )}
        </p>
      </div>
      <div className="flex items-end justify-between pl-1.5">
        <span className="text-base font-bold tabular-nums text-brand-600 dark:text-brand-400">
          {multiVariant ? `dari ${formatRupiah(minPrice)}` : formatRupiah(minPrice)}
        </span>
        <StockTag stock={totalStock} unit={p.unit} />
      </div>
    </button>
  );
}

/** Pemilih bertahap: varian (bila >1) → satuan (bila >1). */
function ProductChooser({
  product,
  groupId,
  onPick,
  onClose,
}: {
  product: ProductWithVariants;
  groupId: string;
  onPick: (v: VariantRow, unit: ProductUnit) => void;
  onClose: () => void;
}) {
  const act = activeVariants(product);
  const units = unitsOf(product);
  const baseUnit = units.find((u) => u.isBase) ?? units[0];
  const [variant, setVariant] = useState<VariantRow | null>(act.length === 1 ? act[0] : null);

  function chooseVariant(v: VariantRow) {
    if (units.length === 1) onPick(v, units[0]);
    else setVariant(v);
  }

  const showUnits = variant !== null;
  const unitSubtitle =
    variant && variant.variantName !== "Default"
      ? `${variant.variantName} · pilih satuan`
      : "Pilih satuan";

  return (
    <Modal
      title={product.name}
      subtitle={showUnits ? unitSubtitle : "Pilih varian"}
      onClose={onClose}
    >
      <div className="space-y-2">
        {!showUnits
          ? act.map((v) => {
              const out = v.stock <= 0;
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={out}
                  onClick={() => chooseVariant(v)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                    out
                      ? "cursor-not-allowed border-line bg-subtle opacity-60"
                      : "border-line bg-card hover:border-brand-400 hover:bg-subtle active:scale-[0.99]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{v.variantName}</p>
                    {v.sku && (
                      <p className="truncate text-xs text-ink-faint tabular-nums">{v.sku}</p>
                    )}
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-brand-600 dark:text-brand-400">
                    {formatRupiah(resolveUnitPrice(v, baseUnit.name, baseUnit.factor, groupId))}
                  </span>
                  <StockTag stock={v.stock} unit={product.unit} min={v.minStock} />
                </button>
              );
            })
          : units.map((u) => {
              const price = resolveUnitPrice(variant!, u.name, u.factor, groupId);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => onPick(variant!, u)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3 text-left transition hover:border-brand-400 hover:bg-subtle active:scale-[0.99]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{u.name}</p>
                    {u.factor > 1 && (
                      <p className="truncate text-xs text-ink-faint tabular-nums">
                        = {u.factor} {product.unit}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-brand-600 dark:text-brand-400">
                    {formatRupiah(price)}
                  </span>
                </button>
              );
            })}
      </div>
    </Modal>
  );
}

function StockTag({ stock, unit, min = 5 }: { stock: number; unit: string; min?: number }) {
  if (stock <= 0) {
    return (
      <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
        Habis
      </span>
    );
  }
  const low = stock <= min;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
        low
          ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
          : "bg-subtle text-ink-muted"
      }`}
    >
      {stock} {unit}
    </span>
  );
}
