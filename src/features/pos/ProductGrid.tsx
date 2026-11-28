import { useMemo, useState } from "react";
import { formatRupiah } from "@/domain/format";
import type { ProductRow } from "@/domain/types";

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

export function ProductGrid({
  products,
  loading,
  query,
  onAdd,
}: {
  products: ProductRow[];
  loading: boolean;
  query: string;
  onAdd: (p: ProductRow) => void;
}) {
  const [category, setCategory] = useState<string>(ALL);

  // Daftar kategori unik (urut) untuk tab.
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.categoryName) set.add(p.categoryName);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      if (category !== ALL && p.categoryName !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.categoryName?.toLowerCase().includes(q)
      );
    });
  }, [products, category, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Tab kategori horizontal */}
      <div
        className="flex shrink-0 gap-2 overflow-x-auto pb-3"
        role="tablist"
        aria-label="Kategori produk"
      >
        <CategoryTab
          label="Semua"
          active={category === ALL}
          onClick={() => setCategory(ALL)}
        />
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

      {/* Grid kartu produk */}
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
              <ProductCard key={p.id} product={p} onAdd={onAdd} />
            ))}
          </div>
        )}
      </div>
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
      className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
        active
          ? "bg-blue-600 text-white shadow-card"
          : "bg-subtle text-ink-muted hover:bg-line"
      }`}
    >
      {dot && (
        <span
          className={`h-2.5 w-2.5 rounded-full ${dot}`}
          aria-hidden="true"
        />
      )}
      {label}
    </button>
  );
}

function ProductCard({
  product: p,
  onAdd,
}: {
  product: ProductRow;
  onAdd: (p: ProductRow) => void;
}) {
  const out = p.stock <= 0;
  return (
    <button
      type="button"
      disabled={out}
      onClick={() => onAdd(p)}
      title={out ? "Stok habis" : `Tambah ${p.name}`}
      className={`relative flex min-h-[112px] flex-col justify-between overflow-hidden rounded-2xl border p-3 text-left transition ${
        out
          ? "cursor-not-allowed border-line bg-subtle opacity-60"
          : "border-line bg-card hover:border-brand-400 hover:shadow-card active:scale-[0.98] active:bg-subtle"
      }`}
    >
      {/* Aksen warna kategori di tepi kiri */}
      <span
        className={`absolute inset-y-0 left-0 w-1.5 ${categoryColor(p.categoryName)}`}
        aria-hidden="true"
      />
      <div className="pl-1.5">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-ink">{p.name}</p>
        {p.categoryName && (
          <p className="mt-0.5 truncate text-xs text-ink-faint">{p.categoryName}</p>
        )}
      </div>
      <div className="flex items-end justify-between pl-1.5">
        <span className="text-base font-bold tabular-nums text-brand-600 dark:text-brand-400">
          {formatRupiah(p.sellPrice)}
        </span>
        <StockTag stock={p.stock} unit={p.unit} />
      </div>
    </button>
  );
}

function StockTag({ stock, unit }: { stock: number; unit: string }) {
  if (stock <= 0) {
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
        Habis
      </span>
    );
  }
  const low = stock <= 5;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
        low
          ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
          : "bg-subtle text-ink-muted"
      }`}
    >
      {stock} {unit}
    </span>
  );
}
