import { useEffect, useRef, type ReactNode } from "react";

/**
 * Kerangka modal form standar (header + body scroll + footer menempel).
 * Semua dialog form di aplikasi memakai ini agar konsisten.
 */
export function Modal({
  title,
  subtitle,
  onClose,
  onSubmit,
  footer,
  children,
  size = "md",
  busy = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSubmit?: (e: React.FormEvent) => void;
  footer?: ReactNode;
  children: ReactNode;
  size?: "md" | "lg";
  busy?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Saat dibuka: pindahkan fokus ke dialog (kecuali anak sudah autoFocus).
  // Saat ditutup: kembalikan fokus ke elemen pemicu.
  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.contains(previouslyFocused)) dialog.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  // Esc untuk menutup (kecuali saat proses berjalan) + jebak fokus (Tab) di
  // dalam dialog agar tak lari ke konten latar.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = focusablesIn(dialog);
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const body = (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-5">{children}</div>
      {footer && (
        <footer className="flex gap-2 border-t border-line p-4">{footer}</footer>
      )}
    </>
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-3xl bg-card shadow-pop outline-none ${
          size === "lg" ? "max-w-lg" : "max-w-md"
        }`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{title}</h2>
            {subtitle && <p className="truncate text-xs text-ink-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="shrink-0 rounded-lg p-1.5 text-ink-faint transition hover:bg-subtle hover:text-ink"
          >
            <CloseIcon />
          </button>
        </header>
        {onSubmit ? (
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            {body}
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">{body}</div>
        )}
      </div>
    </div>
  );
}

/** Footer baku: tombol Batal + tombol aksi utama (submit). */
export function ModalFooter({
  pending,
  onClose,
  label,
  cancelLabel = "Batal",
}: {
  pending?: boolean;
  onClose: () => void;
  label: string;
  cancelLabel?: string;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onClose}
        className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
      >
        {cancelLabel}
      </button>
      <button
        type="submit"
        disabled={pending}
        className="flex-1 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
      >
        {pending ? "Menyimpan…" : label}
      </button>
    </>
  );
}

/** Elemen fokusabel di dalam sebuah container (untuk jebakan fokus modal). */
function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}
