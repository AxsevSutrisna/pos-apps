const DEFAULT_LOW_STOCK = 5; // ambang peringatan default bila tak ditentukan

/**
 * Badge stok: merah (habis), kuning (menipis ≤ min), hijau/netral (aman).
 * Status tidak hanya lewat warna: habis/menipis diberi ikon peringatan, dan
 * status lengkap diumumkan ke pembaca layar + tooltip.
 *
 * - `calm`: kondisi "aman" tampil netral (bukan hijau) — untuk daftar padat
 *   seperti grid POS agar tidak penuh warna.
 * - `outText`: teks khusus saat habis (mis. "Habis"); default "0 {unit}".
 */
export function StockBadge({
  qty,
  unit,
  min = DEFAULT_LOW_STOCK,
  calm = false,
  outText,
  className = "",
}: {
  qty: number;
  unit: string;
  min?: number;
  calm?: boolean;
  outText?: string;
  className?: string;
}) {
  const status = qty <= 0 ? "out" : qty <= min ? "low" : "ok";
  const tone =
    status === "out"
      ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : status === "low"
        ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
        : calm
          ? "bg-subtle text-ink-muted"
          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  const statusLabel =
    status === "out" ? "stok habis" : status === "low" ? "stok menipis" : "stok aman";
  return (
    <span
      title={statusLabel}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold tabular-nums ${tone} ${className}`}
    >
      {status !== "ok" && <AlertMark />}
      {status === "out" && outText ? outText : `${qty} ${unit}`}
      <span className="sr-only"> ({statusLabel})</span>
    </span>
  );
}

function AlertMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}
