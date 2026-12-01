/**
 * Tampilan state GAGAL MUAT yang dipakai bersama di halaman data.
 * Menyertakan pesan sebab + tombol "Coba lagi" (bila onRetry diberikan),
 * agar kegagalan tidak tersamar sebagai "data kosong".
 */
export function ErrorState({
  message,
  onRetry,
  className = "",
}: {
  message?: string | null;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center gap-3 px-4 py-10 text-center ${className}`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
        <WarnIcon />
      </span>
      <div>
        <p className="text-sm font-semibold text-ink">Gagal memuat data</p>
        <p className="mx-auto mt-0.5 max-w-sm text-sm text-ink-muted">
          {message || "Terjadi kesalahan saat mengambil data. Coba muat ulang."}
        </p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition hover:border-brand-500 hover:text-brand-600"
        >
          Coba lagi
        </button>
      )}
    </div>
  );
}

function WarnIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}
