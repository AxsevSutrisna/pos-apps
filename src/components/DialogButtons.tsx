/** Tombol Batal + Simpan untuk dialog form. */
export function DialogButtons({
  pending,
  onClose,
  label,
}: {
  pending: boolean;
  onClose: () => void;
  label: string;
}) {
  return (
    <div className="flex gap-2 pt-2">
      <button
        type="button"
        onClick={onClose}
        className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium dark:border-slate-700"
      >
        Batal
      </button>
      <button
        type="submit"
        disabled={pending}
        className="flex-1 rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
      >
        {pending ? "Menyimpan…" : label}
      </button>
    </div>
  );
}
