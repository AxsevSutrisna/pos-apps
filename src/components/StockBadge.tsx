const DEFAULT_LOW_STOCK = 5; // ambang peringatan default bila tak ditentukan

/** Badge stok: merah (habis), kuning (menipis ≤ min), hijau (aman). */
export function StockBadge({
  qty,
  unit,
  min = DEFAULT_LOW_STOCK,
}: {
  qty: number;
  unit: string;
  min?: number;
}) {
  const tone =
    qty <= 0
      ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : qty <= min
        ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  return (
    <span
      className={`inline-block rounded-md px-2 py-1 text-xs font-semibold tabular-nums ${tone}`}
    >
      {qty} {unit}
    </span>
  );
}
