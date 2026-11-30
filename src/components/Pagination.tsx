/**
 * Pagination presentational (client-side). Menampilkan rentang "A–B dari N" dan
 * tombol halaman bernomor dengan elipsis bila halaman banyak.
 */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  onPage,
  onPageSize,
  pageSizeOptions = [10, 25, 50, 100],
  unit = "item",
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
  /** Bila diberikan, tampilkan pemilih "Tampilkan N baris". */
  onPageSize?: (size: number) => void;
  pageSizeOptions?: number[];
  unit?: string;
}) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-xs text-ink-muted tabular-nums">
          Menampilkan <b className="text-ink">{from}</b>–<b className="text-ink">{to}</b> dari{" "}
          <b className="text-ink">{total}</b> {unit}
        </p>
        {onPageSize && (
          <label className="flex items-center gap-1.5 text-xs text-ink-muted">
            <span>Tampilkan</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
              aria-label="Jumlah baris per halaman"
              className="rounded-lg border border-line bg-subtle px-2 py-1 text-xs text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              {pageSizeOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>baris</span>
          </label>
        )}
      </div>

      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <PageBtn disabled={page <= 1} onClick={() => onPage(page - 1)} label="Sebelumnya">
            ‹
          </PageBtn>
          {pageList(page, pageCount).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-1.5 text-sm text-ink-faint">
                …
              </span>
            ) : (
              <button
                key={p}
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
                className={`h-8 min-w-8 rounded-lg px-2 text-sm font-medium tabular-nums transition ${
                  p === page
                    ? "bg-brand-600 text-white"
                    : "border border-line text-ink-muted hover:bg-subtle hover:text-ink"
                }`}
              >
                {p}
              </button>
            ),
          )}
          <PageBtn disabled={page >= pageCount} onClick={() => onPage(page + 1)} label="Berikutnya">
            ›
          </PageBtn>
        </div>
      )}
    </div>
  );
}

function PageBtn({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted transition hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Daftar nomor halaman dengan elipsis: 1 … p-1 p p+1 … N. */
function pageList(page: number, count: number): (number | "…")[] {
  const set = new Set<number>([1, count, page, page - 1, page + 1]);
  const nums = [...set].filter((p) => p >= 1 && p <= count).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  let prev = 0;
  for (const p of nums) {
    if (p - prev > 1) out.push("…");
    out.push(p);
    prev = p;
  }
  return out;
}
