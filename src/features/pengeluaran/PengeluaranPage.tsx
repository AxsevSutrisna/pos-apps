import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { recordAudit } from "@/services/audit";
import { formatRupiah } from "@/domain/format";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import type { ExpenseRow } from "@/domain/types";

const RANGES = [
  { days: 1, label: "Hari ini" },
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
];

const CATEGORIES = ["Operasional", "Gaji", "Sewa", "Listrik & Air", "Transport", "Lain-lain"];

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PengeluaranPage() {
  const { user } = useAuth();
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ExpenseRow | null>(null);

  const { from, to } = useMemo(() => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [days]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then((r) => r.listExpenses({ fromISO: from, toISO: to, limit: 300 }))
      .then((d) => {
        if (alive) setRows(d);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat pengeluaran");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [from, to, tick]);

  const refresh = () => setTick((t) => t + 1);
  const total = useMemo(() => rows.reduce((s, e) => s + e.amount, 0), [rows]);

  async function doDelete() {
    if (!confirmDelete) return;
    const repo = await getRepo();
    await repo.deleteExpense(confirmDelete.id);
    await recordAudit({
      userId: user?.id ?? null,
      userName: user?.name ?? null,
      action: "EXPENSE_DELETE",
      detail: `${confirmDelete.category ?? "Pengeluaran"} · ${formatRupiah(confirmDelete.amount)}`,
      refType: "EXPENSE",
      refId: confirmDelete.id,
    });
    setConfirmDelete(null);
    refresh();
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pengeluaran</h1>
        <p className="text-sm text-ink-muted">Biaya operasional untuk menghitung laba bersih</p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg bg-subtle p-1">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  days === r.days
                    ? "bg-card text-brand-600 shadow-card dark:text-brand-400"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setFormOpen(true)}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            Tambah pengeluaran
          </button>
        </div>

        <div className="flex items-baseline justify-between rounded-xl bg-app px-4 py-3">
          <span className="text-sm text-ink-muted">Total pengeluaran ({RANGES.find((r) => r.days === days)?.label})</span>
          <span className="text-xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {formatRupiah(total)}
          </span>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">Belum ada pengeluaran pada rentang ini.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Tanggal</th>
                  <th className="px-4 py-2.5">Kategori</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Catatan</th>
                  <th className="px-4 py-2.5 text-right">Nominal</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 tabular-nums text-ink-muted">{fmtDate(e.at)}</td>
                    <td className="px-4 py-2.5 font-medium">{e.category ?? "—"}</td>
                    <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">{e.note ?? "—"}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(e.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => setConfirmDelete(e)}
                        aria-label="Hapus pengeluaran"
                        className="rounded-lg px-2 py-1 text-xs font-medium text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen && (
        <ExpenseFormDialog
          onClose={() => setFormOpen(false)}
          onDone={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}

      {confirmDelete && (
        <Modal
          title="Hapus pengeluaran?"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={doDelete}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700"
              >
                Hapus
              </button>
            </>
          }
        >
          <p className="text-sm text-ink-muted">
            Hapus pengeluaran {confirmDelete.category ? `"${confirmDelete.category}" ` : ""}
            senilai {formatRupiah(confirmDelete.amount)}?
          </p>
        </Modal>
      )}
    </div>
  );
}

function ExpenseFormDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const [amount, setAmount] = useState(0);
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (amount <= 0) {
      setErr("Nominal harus lebih dari nol");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      const at = date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
      await repo.createExpense({ amount, category, note, at, userId: user?.id });
      await recordAudit({
        userId: user?.id ?? null,
        userName: user?.name ?? null,
        action: "EXPENSE_ADD",
        detail: `${category.trim() || "Pengeluaran"} · ${formatRupiah(amount)}`,
        refType: "EXPENSE",
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Tambah pengeluaran"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan" />}
    >
      <div className="space-y-3">
        <Field label="Nominal *">
          <input
            value={amount === 0 ? "" : String(amount)}
            onChange={(e) => setAmount(parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)}
            inputMode="numeric"
            autoFocus
            aria-label="Nominal pengeluaran"
            placeholder="0"
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-lg font-semibold tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
        </Field>
        <p className="-mt-1 text-xs text-ink-muted">{formatRupiah(amount)}</p>
        <Field label="Kategori">
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            list="expense-categories"
            placeholder="mis. Operasional"
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <datalist id="expense-categories">
            {CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Tanggal">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
        </Field>
        <Field label="Catatan">
          <Input value={note} onChange={setNote} placeholder="opsional" />
        </Field>
      </div>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}
