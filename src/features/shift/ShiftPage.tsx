import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAuth } from "@/app/auth";
import { recordAudit } from "@/services/audit";
import { formatRupiah } from "@/domain/format";
import { formatZReportText, type ZReportData } from "@/domain/receipt";
import { printReceiptSystem, printZReportWithPrefs } from "@/services/printing";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import {
  DEFAULT_PRINT_PREFS,
  DEFAULT_RECEIPT_CONFIG,
  type CashMovementType,
  type CashSession,
  type CashSessionSummary,
  type PayMethod,
  type PrinterConfig,
  type PrintPrefs,
  type ReceiptConfig,
  type StoreInfo,
} from "@/domain/types";

const METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ShiftPage() {
  const { user } = useAuth();
  const [active, setActive] = useState<CashSessionSummary | null>(null);
  const [history, setHistory] = useState<CashSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const [openShift, setOpenShift] = useState(false);
  const [moveType, setMoveType] = useState<CashMovementType | null>(null);
  const [closeShift, setCloseShift] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailJustClosed, setDetailJustClosed] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then(async (r) => {
        const [a, h] = await Promise.all([r.getActiveCashSession(), r.listCashSessions(30)]);
        if (alive) {
          setActive(a);
          setHistory(h);
        }
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat data shift");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const refresh = () => setTick((t) => t + 1);
  const closedHistory = useMemo(
    () => history.filter((s) => s.status === "CLOSED"),
    [history],
  );

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Shift / Kas</h1>
        <p className="text-sm text-ink-muted">Buka &amp; tutup kas, catat kas masuk/keluar, cek selisih laci</p>
      </header>

      <div className="space-y-5 px-6 py-5">
        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : active ? (
          <section className="rounded-2xl border border-line bg-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  Shift terbuka
                </span>
                <p className="mt-1 text-sm text-ink-muted">
                  Dibuka {fmtDateTime(active.session.openedAt)}
                  {active.session.openedByName ? ` · ${active.session.openedByName}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setMoveType("CASH_IN")}
                  className="rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-subtle"
                >
                  Kas masuk
                </button>
                <button
                  onClick={() => setMoveType("CASH_OUT")}
                  className="rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-subtle"
                >
                  Kas keluar
                </button>
                <button
                  onClick={() => setCloseShift(true)}
                  className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
                >
                  Tutup shift
                </button>
              </div>
            </div>
            <SummaryView summary={active} />
          </section>
        ) : (
          <section className="rounded-2xl border border-dashed border-line bg-subtle p-8 text-center">
            <p className="text-sm font-medium text-ink">Belum ada shift terbuka</p>
            <p className="mt-1 text-sm text-ink-muted">
              Buka shift dengan mencatat kas awal (modal laci) untuk mulai melacak uang tunai.
            </p>
            <button
              onClick={() => setOpenShift(true)}
              className="mt-4 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Buka shift
            </button>
          </section>
        )}

        {!loading && !loadError && (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-ink-muted">Riwayat shift</h2>
            {closedHistory.length === 0 ? (
              <p className="rounded-xl border border-line bg-card px-4 py-6 text-center text-sm text-ink-faint">
                Belum ada shift yang ditutup.
              </p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-line">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                      <th className="px-4 py-2.5">Dibuka</th>
                      <th className="hidden px-4 py-2.5 sm:table-cell">Ditutup</th>
                      <th className="px-4 py-2.5 text-right">Perkiraan</th>
                      <th className="px-4 py-2.5 text-right">Dihitung</th>
                      <th className="px-4 py-2.5 text-right">Selisih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {closedHistory.map((s) => {
                      const variance =
                        s.countedCash != null && s.expectedCash != null
                          ? s.countedCash - s.expectedCash
                          : null;
                      return (
                        <tr
                          key={s.id}
                          onClick={() => {
                            setDetailJustClosed(false);
                            setDetailId(s.id);
                          }}
                          className="cursor-pointer transition hover:bg-subtle"
                        >
                          <td className="px-4 py-2.5 tabular-nums">{fmtDateTime(s.openedAt)}</td>
                          <td className="hidden px-4 py-2.5 tabular-nums text-ink-muted sm:table-cell">
                            {s.closedAt ? fmtDateTime(s.closedAt) : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">
                            {s.expectedCash != null ? formatRupiah(s.expectedCash) : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {s.countedCash != null ? formatRupiah(s.countedCash) : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {variance == null ? "—" : <VarianceTag value={variance} />}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {openShift && (
        <OpenShiftDialog
          userId={user?.id}
          userName={user?.name}
          onClose={() => setOpenShift(false)}
          onDone={() => {
            setOpenShift(false);
            refresh();
          }}
        />
      )}
      {moveType && (
        <MovementDialog
          type={moveType}
          userId={user?.id}
          userName={user?.name}
          onClose={() => setMoveType(null)}
          onDone={() => {
            setMoveType(null);
            refresh();
          }}
        />
      )}
      {closeShift && active && (
        <CloseShiftDialog
          expected={active.expectedCash}
          userId={user?.id}
          userName={user?.name}
          onClose={() => setCloseShift(false)}
          onDone={() => {
            const closedId = active.session.id;
            setCloseShift(false);
            refresh();
            setDetailJustClosed(true);
            setDetailId(closedId);
          }}
        />
      )}
      {detailId && (
        <SessionDetailDialog
          id={detailId}
          justClosed={detailJustClosed}
          onClose={() => {
            setDetailId(null);
            setDetailJustClosed(false);
          }}
        />
      )}
    </div>
  );
}

function VarianceTag({ value }: { value: number }) {
  if (value === 0)
    return (
      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
        Pas
      </span>
    );
  const short = value < 0;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
        short
          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      }`}
    >
      {short ? "Kurang " : "Lebih "}
      {formatRupiah(Math.abs(value))}
    </span>
  );
}

function SummaryView({ summary }: { summary: CashSessionSummary }) {
  const s = summary;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Kas awal" value={formatRupiah(s.session.openingFloat)} />
        <Stat label="Penjualan tunai" value={formatRupiah(s.cashSales)} />
        <Stat label="Kas masuk" value={formatRupiah(s.cashIn)} />
        <Stat label="Kas keluar" value={formatRupiah(s.cashOut)} />
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-app px-4 py-3">
        <span className="text-sm text-ink-muted">
          {s.session.status === "OPEN" ? "Perkiraan di laci sekarang" : "Perkiraan di laci"}
        </span>
        <span className="text-2xl font-bold tabular-nums text-brand-600 dark:text-brand-400">
          {formatRupiah(s.expectedCash)}
        </span>
      </div>

      {s.session.status === "CLOSED" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label="Uang dihitung" value={formatRupiah(s.session.countedCash ?? 0)} />
          <div className="rounded-xl border border-line bg-card px-4 py-3">
            <p className="text-xs text-ink-muted">Selisih</p>
            <div className="mt-1">
              {s.variance == null ? "—" : <VarianceTag value={s.variance} />}
            </div>
          </div>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-semibold text-ink-muted">
          Pembayaran ({s.salesCount} transaksi)
        </p>
        {s.byMethod.length === 0 ? (
          <p className="text-sm text-ink-faint">Belum ada penjualan.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {s.byMethod.map((m) => (
              <li key={m.method} className="flex items-center justify-between px-3 py-2 text-sm">
                <span className="text-ink-muted">
                  {METHOD_LABEL[m.method]} · {m.count}×
                </span>
                <span className="font-semibold tabular-nums">{formatRupiah(m.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {s.movements.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-ink-muted">Kas masuk / keluar</p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {s.movements.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate">
                    {m.type === "CASH_IN" ? "Masuk" : "Keluar"}
                    {m.note ? ` · ${m.note}` : ""}
                  </p>
                  <p className="text-xs text-ink-faint tabular-nums">
                    {fmtDateTime(m.at)}
                    {m.userName ? ` · ${m.userName}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    m.type === "CASH_IN"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {m.type === "CASH_IN" ? "+" : "−"}
                  {formatRupiah(m.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-0.5 text-lg font-bold tabular-nums">{value}</p>
    </div>
  );
}

/** Input angka Rupiah (digit saja) dengan pratinjau terformat. */
function MoneyInput({
  value,
  onChange,
  autoFocus,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  autoFocus?: boolean;
  label: string;
}) {
  return (
    <input
      value={value === 0 ? "" : String(value)}
      onChange={(e) => onChange(parseInt(e.target.value.replace(/[^\d]/g, ""), 10) || 0)}
      inputMode="numeric"
      autoFocus={autoFocus}
      aria-label={label}
      placeholder="0"
      className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-lg font-semibold tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
    />
  );
}

function OpenShiftDialog({
  userId,
  userName,
  onClose,
  onDone,
}: {
  userId?: string;
  userName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.openCashSession({ openingFloat: amount, userId, note: note.trim() || null });
      await recordAudit({
        userId: userId ?? null,
        userName: userName ?? null,
        action: "SHIFT_OPEN",
        detail: `Modal awal ${formatRupiah(amount)}`,
        refType: "SHIFT",
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal membuka shift");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Buka shift"
      subtitle="Catat kas awal di laci"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Buka shift" />}
    >
      <Field label="Kas awal (modal laci)">
        <MoneyInput value={amount} onChange={setAmount} autoFocus label="Kas awal" />
      </Field>
      <p className="mb-3 mt-1 text-xs text-ink-muted">{formatRupiah(amount)}</p>
      <Field label="Catatan (opsional)">
        <Input value={note} onChange={setNote} placeholder="mis. shift pagi" />
      </Field>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}

function MovementDialog({
  type,
  userId,
  userName,
  onClose,
  onDone,
}: {
  type: CashMovementType;
  userId?: string;
  userName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isIn = type === "CASH_IN";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.addCashMovement({ type, amount, note: note.trim() || null, userId });
      await recordAudit({
        userId: userId ?? null,
        userName: userName ?? null,
        action: isIn ? "CASH_IN" : "CASH_OUT",
        detail: `${formatRupiah(amount)}${note.trim() ? ` · ${note.trim()}` : ""}`,
        refType: "SHIFT",
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isIn ? "Kas masuk" : "Kas keluar"}
      subtitle={isIn ? "Tambah uang ke laci" : "Ambil uang dari laci"}
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan" />}
    >
      <Field label="Nominal">
        <MoneyInput value={amount} onChange={setAmount} autoFocus label="Nominal" />
      </Field>
      <p className="mb-3 mt-1 text-xs text-ink-muted">{formatRupiah(amount)}</p>
      <Field label={isIn ? "Keterangan" : "Keterangan (mis. beli galon, setor)"}>
        <Input value={note} onChange={setNote} placeholder="opsional" />
      </Field>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}

function CloseShiftDialog({
  expected,
  userId,
  userName,
  onClose,
  onDone,
}: {
  expected: number;
  userId?: string;
  userName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const variance = counted - expected;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const repo = await getRepo();
      await repo.closeCashSession({ countedCash: counted, note: note.trim() || null, userId });
      await recordAudit({
        userId: userId ?? null,
        userName: userName ?? null,
        action: "SHIFT_CLOSE",
        detail: `Tunai dihitung ${formatRupiah(counted)} · selisih ${formatRupiah(variance)}`,
        refType: "SHIFT",
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menutup shift");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Tutup shift"
      subtitle="Hitung uang fisik di laci"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Tutup shift" />}
    >
      <div className="mb-3 flex items-baseline justify-between rounded-xl bg-app px-4 py-3">
        <span className="text-sm text-ink-muted">Perkiraan di laci</span>
        <span className="text-lg font-bold tabular-nums">{formatRupiah(expected)}</span>
      </div>
      <Field label="Uang fisik dihitung">
        <MoneyInput value={counted} onChange={setCounted} autoFocus label="Uang dihitung" />
      </Field>
      <div className="mb-3 mt-2 flex items-center justify-between">
        <span className="text-xs text-ink-muted">Selisih</span>
        <VarianceTag value={variance} />
      </div>
      <Field label="Catatan (opsional)">
        <Input value={note} onChange={setNote} placeholder="mis. selisih karena kembalian" />
      </Field>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}

function SessionDetailDialog({
  id,
  justClosed,
  onClose,
}: {
  id: string;
  justClosed?: boolean;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState<CashSessionSummary | null>(null);
  const [printEnv, setPrintEnv] = useState<{
    store: StoreInfo;
    printer: PrinterConfig | null;
    receiptCfg: ReceiptConfig;
    printPrefs: PrintPrefs;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  const [printStatus, setPrintStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then(async (r) => {
        const [s, store, printer, receiptCfg, printPrefs] = await Promise.all([
          r.getCashSessionSummary(id),
          r.getStore(),
          r.getPrinterConfig(),
          r.getReceiptConfig(),
          r.getPrintPrefs(),
        ]);
        if (alive) {
          setSummary(s);
          setPrintEnv({ store, printer, receiptCfg, printPrefs });
        }
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : "Gagal memuat");
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const zData = useMemo<ZReportData | null>(() => {
    if (!summary) return null;
    return {
      store: printEnv?.store ?? { name: "Toko" },
      summary,
    };
  }, [summary, printEnv]);

  const zText = useMemo(() => {
    if (!zData) return "";
    const width = (printEnv?.receiptCfg ?? DEFAULT_RECEIPT_CONFIG).paperWidth;
    return formatZReportText(zData, width);
  }, [zData, printEnv]);

  async function doPrintZ() {
    if (!zData) return;
    const prefs = printEnv?.printPrefs ?? DEFAULT_PRINT_PREFS;
    setPrintStatus(null);
    if (prefs.method === "none") {
      setShowPreview(true);
      setPrintStatus({
        ok: true,
        text: "Mode cetak diatur 'Tanpa cetak'. Gunakan pratinjau atau dialog sistem di bawah.",
      });
      return;
    }
    setPrintBusy(true);
    try {
      const res = await printZReportWithPrefs(zData, {
        printer: printEnv?.printer ?? null,
        receiptConfig: printEnv?.receiptCfg,
        printPrefs: prefs,
      });
      if (res.status === "error") {
        setShowPreview(true);
        setPrintStatus({ ok: false, text: res.note ?? "Gagal mencetak Laporan Z." });
      } else {
        setPrintStatus({ ok: true, text: res.note ?? "Laporan Z tercetak." });
      }
    } finally {
      setPrintBusy(false);
    }
  }

  return (
    <Modal
      title={justClosed ? "Shift ditutup — Laporan Z" : "Detail shift"}
      subtitle={summary ? fmtDateTime(summary.session.openedAt) : undefined}
      size="lg"
      onClose={onClose}
    >
      {err ? (
        <ErrorState message={err} />
      ) : !summary ? (
        <p className="py-6 text-center text-sm text-ink-faint">Memuat…</p>
      ) : (
        <div className="space-y-4">
          {justClosed && (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              Shift berhasil ditutup. Anda dapat mencetak rekap Laporan Z di bawah ini.
            </p>
          )}
          <SummaryView summary={summary} />
          <div className="space-y-2 border-t border-line pt-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={doPrintZ}
                disabled={printBusy}
                className="flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
              >
                {printBusy ? "Mencetak…" : "Cetak Laporan Z"}
              </button>
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="rounded-xl border border-line px-3.5 py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
              >
                {showPreview ? "Tutup pratinjau" : "Pratinjau"}
              </button>
            </div>
            {printStatus && (
              <p
                role={printStatus.ok ? "status" : "alert"}
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  printStatus.ok
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"
                }`}
              >
                {printStatus.text}
              </p>
            )}
            {showPreview && zText && (
              <div className="rounded-xl border border-line bg-subtle p-3">
                <pre className="max-h-60 overflow-auto whitespace-pre font-mono text-xs leading-relaxed text-ink">
                  {zText}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    printReceiptSystem(zText);
                    setPrintStatus({ ok: true, text: "Dialog cetak dibuka." });
                  }}
                  className="mt-2 w-full rounded-lg border border-line bg-card py-2 text-xs font-semibold text-ink transition hover:bg-app"
                >
                  Cetak via dialog sistem
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
