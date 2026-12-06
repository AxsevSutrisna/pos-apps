import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { recordAudit } from "@/services/audit";
import { formatRupiah } from "@/domain/format";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import type {
  CustomerRow,
  PayMethod,
  ReceivableRow,
  SaleListRow,
} from "@/domain/types";

const METHODS: PayMethod[] = ["CASH", "QRIS", "CARD"];
const METHOD_LABEL: Record<PayMethod, string> = { CASH: "Tunai", QRIS: "QRIS", CARD: "Kartu" };

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PelangganPage() {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    const id = setTimeout(() => {
      getRepo()
        .then((r) => r.listCustomers(query))
        .then((d) => {
          if (alive) setRows(d);
        })
        .catch((e) => {
          if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat pelanggan");
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [query, tick]);

  const refresh = () => setTick((t) => t + 1);
  const totalOutstanding = useMemo(() => rows.reduce((s, c) => s + c.outstanding, 0), [rows]);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pelanggan</h1>
        <p className="text-sm text-ink-muted">Data pelanggan, riwayat belanja &amp; piutang (kasbon)</p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="w-full max-w-xs">
            <Input value={query} onChange={setQuery} placeholder="Cari nama / no. HP…" aria-label="Cari pelanggan" />
          </div>
          <div className="flex items-center gap-3">
            {totalOutstanding > 0 && (
              <span className="text-sm text-ink-muted">
                Total piutang:{" "}
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {formatRupiah(totalOutstanding)}
                </span>
              </span>
            )}
            <button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Tambah pelanggan
            </button>
          </div>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {query ? "Pelanggan tidak ditemukan." : "Belum ada pelanggan."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Nama</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">No. HP</th>
                  <th className="px-4 py-2.5 text-right">Piutang</th>
                  <th className="hidden px-4 py-2.5 text-right md:table-cell">Total belanja</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setDetailId(c.id)}
                    className="cursor-pointer transition hover:bg-subtle"
                  >
                    <td className="px-4 py-2.5 font-medium">{c.name}</td>
                    <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">{c.phone ?? "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {c.outstanding > 0 ? (
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          {formatRupiah(c.outstanding)}
                        </span>
                      ) : (
                        <span className="text-ink-faint">—</span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 text-right tabular-nums text-ink-muted md:table-cell">
                      {formatRupiah(c.totalSpent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen && (
        <CustomerFormDialog
          editing={editing}
          onClose={() => setFormOpen(false)}
          onDone={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}
      {detailId && (
        <CustomerDetailDialog
          customerId={detailId}
          onClose={() => setDetailId(null)}
          onEdit={(c) => {
            setDetailId(null);
            setEditing(c);
            setFormOpen(true);
          }}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function CustomerFormDialog({
  editing,
  onClose,
  onDone,
}: {
  editing: CustomerRow | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [phone, setPhone] = useState(editing?.phone ?? "");
  const [address, setAddress] = useState(editing?.address ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setErr("Nama wajib diisi");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      if (editing) {
        await repo.updateCustomer({ id: editing.id, name, phone, address, note });
      } else {
        await repo.createCustomer({ name, phone, address, note });
      }
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? "Ubah pelanggan" : "Tambah pelanggan"}
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan" />}
    >
      <div className="space-y-3">
        <Field label="Nama *">
          <Input value={name} onChange={setName} autoFocus placeholder="Nama pelanggan" />
        </Field>
        <Field label="No. HP">
          <Input value={phone} onChange={setPhone} inputMode="numeric" placeholder="08…" />
        </Field>
        <Field label="Alamat">
          <Input value={address} onChange={setAddress} />
        </Field>
        <Field label="Catatan">
          <Input value={note} onChange={setNote} />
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

function CustomerDetailDialog({
  customerId,
  onClose,
  onEdit,
  onChanged,
}: {
  customerId: string;
  onClose: () => void;
  onEdit: (c: CustomerRow) => void;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const [customer, setCustomer] = useState<CustomerRow | null>(null);
  const [receivables, setReceivables] = useState<ReceivableRow[]>([]);
  const [sales, setSales] = useState<SaleListRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [payFor, setPayFor] = useState<ReceivableRow | null>(null);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then(async (r) => {
        const [list, rcv, sl] = await Promise.all([
          r.listCustomers(),
          r.listReceivables({ customerId }),
          r.listSales({ customerId, limit: 20 }),
        ]);
        if (alive) {
          setCustomer(list.find((c) => c.id === customerId) ?? null);
          setReceivables(rcv);
          setSales(sl);
        }
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : "Gagal memuat");
      });
    return () => {
      alive = false;
    };
  }, [customerId, tick]);

  const openReceivables = receivables.filter((r) => r.status === "OPEN");
  const totalOutstanding = openReceivables.reduce((s, r) => s + r.remaining, 0);

  return (
    <Modal title={customer?.name ?? "Pelanggan"} subtitle={customer?.phone ?? undefined} size="lg" onClose={onClose}>
      {err ? (
        <ErrorState message={err} />
      ) : !customer ? (
        <p className="py-6 text-center text-sm text-ink-faint">Memuat…</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm text-ink-muted">
              {customer.address && <p>{customer.address}</p>}
              {customer.note && <p className="text-ink-faint">{customer.note}</p>}
            </div>
            <button
              onClick={() => onEdit(customer)}
              className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink transition hover:bg-subtle"
            >
              Ubah data
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-card px-4 py-3">
              <p className="text-xs text-ink-muted">Piutang berjalan</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatRupiah(totalOutstanding)}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-card px-4 py-3">
              <p className="text-xs text-ink-muted">Total belanja</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums">{formatRupiah(customer.totalSpent)}</p>
            </div>
          </div>

          {/* Piutang */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink-muted">Piutang (kasbon)</p>
            {receivables.length === 0 ? (
              <p className="rounded-xl border border-line bg-card px-4 py-4 text-center text-sm text-ink-faint">
                Tidak ada piutang.
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {receivables.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {r.saleNumber ?? "Piutang"}
                        {r.status === "PAID" && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            Lunas
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {fmtDate(r.createdAt)} · pokok {formatRupiah(r.amount)}
                        {r.paidAmount > 0 ? ` · terbayar ${formatRupiah(r.paidAmount)}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {r.status === "OPEN" ? (
                        <>
                          <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                            {formatRupiah(r.remaining)}
                          </span>
                          <button
                            onClick={() => setPayFor(r)}
                            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"
                          >
                            Bayar
                          </button>
                        </>
                      ) : (
                        <span className="text-sm tabular-nums text-ink-faint">
                          {formatRupiah(r.amount)}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Riwayat belanja */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink-muted">Riwayat belanja terakhir</p>
            {sales.length === 0 ? (
              <p className="rounded-xl border border-line bg-card px-4 py-4 text-center text-sm text-ink-faint">
                Belum ada transaksi.
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {sales.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{s.number}</span>
                      <span className="block text-xs text-ink-muted tabular-nums">{fmtDate(s.at)}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{formatRupiah(s.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {payFor && (
        <PayReceivableDialog
          receivable={payFor}
          userId={user?.id}
          userName={user?.name}
          onClose={() => setPayFor(null)}
          onDone={() => {
            setPayFor(null);
            setTick((t) => t + 1);
            onChanged();
          }}
        />
      )}
    </Modal>
  );
}

function PayReceivableDialog({
  receivable,
  userId,
  userName,
  onClose,
  onDone,
}: {
  receivable: ReceivableRow;
  userId?: string;
  userName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(receivable.remaining);
  const [method, setMethod] = useState<PayMethod>("CASH");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.payReceivable({ receivableId: receivable.id, amount, method, userId });
      await recordAudit({
        userId: userId ?? null,
        userName: userName ?? null,
        action: "PAY_RECEIVABLE",
        detail: `${receivable.customerName ?? "Pelanggan"} · ${formatRupiah(amount)} (${method})`,
        refType: "RECEIVABLE",
        refId: receivable.id,
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan pembayaran");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Bayar piutang"
      subtitle={`Sisa ${formatRupiah(receivable.remaining)}`}
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan pembayaran" />}
    >
      <Field label="Nominal">
        <input
          value={amount === 0 ? "" : String(amount)}
          onChange={(e) => setAmount(parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)}
          inputMode="numeric"
          autoFocus
          aria-label="Nominal bayar"
          className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-lg font-semibold tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
        />
      </Field>
      <p className="mb-3 mt-1 text-xs text-ink-muted">{formatRupiah(amount)}</p>
      <Field label="Metode">
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value as PayMethod)}
          className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </Field>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}
