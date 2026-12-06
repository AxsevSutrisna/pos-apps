import { useEffect, useState } from "react";
import { getRepo } from "@/data/repo";
import { formatRupiah } from "@/domain/format";
import { ErrorState, Field, Input, Modal, ModalFooter } from "@/components";
import type { Promo, PromoKind } from "@/domain/promo";

const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const KIND_LABEL: Record<PromoKind, string> = {
  ORDER_PERCENT: "Diskon persen",
  ORDER_AMOUNT: "Potongan nominal",
  BUY_X_GET_Y: "Beli X dapat Y",
};

type VariantOption = { id: string; label: string };

function scheduleSummary(p: Promo): string {
  const parts: string[] = [];
  if (p.startDate || p.endDate) parts.push(`${p.startDate ?? "…"} s/d ${p.endDate ?? "…"}`);
  if (p.daysOfWeek.length > 0 && p.daysOfWeek.length < 7)
    parts.push(p.daysOfWeek.map((d) => DAY_LABELS[d]).join(", "));
  if (p.startTime && p.endTime) parts.push(`${p.startTime}–${p.endTime}`);
  return parts.length ? parts.join(" · ") : "Selalu";
}

function valueSummary(p: Promo): string {
  if (p.kind === "ORDER_PERCENT")
    return `${p.value}%${p.maxDiscount > 0 ? ` (maks ${formatRupiah(p.maxDiscount)})` : ""}`;
  if (p.kind === "BUY_X_GET_Y")
    return `${p.getDiscountPct === 100 ? "Gratis" : `-${p.getDiscountPct}%`} · beli ${p.buyQty}/dapat ${p.getQty}`;
  return formatRupiah(p.value);
}

export function PromoPage() {
  const [rows, setRows] = useState<Promo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Promo | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Promo | null>(null);
  const [variants, setVariants] = useState<VariantOption[]>([]);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.listCatalog())
      .then((cat) => {
        if (!alive) return;
        const out: VariantOption[] = [];
        for (const p of cat)
          for (const v of p.variants) {
            if (!v.isActive) continue;
            out.push({
              id: v.id,
              label:
                v.variantName && v.variantName !== "Default"
                  ? `${v.productName} – ${v.variantName}`
                  : v.productName,
            });
          }
        setVariants(out);
      })
      .catch(() => {
        /* daftar varian opsional untuk form BXGY */
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    getRepo()
      .then((r) => r.listPromos())
      .then((d) => {
        if (alive) setRows(d);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : "Gagal memuat promo");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const refresh = () => setTick((t) => t + 1);

  async function doDelete() {
    if (!confirmDelete) return;
    const repo = await getRepo();
    await repo.deletePromo(confirmDelete.id);
    setConfirmDelete(null);
    refresh();
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Promo &amp; Voucher</h1>
        <p className="text-sm text-ink-muted">
          Diskon otomatis &amp; kode voucher tingkat nota, dengan jadwal (happy hour)
        </p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex justify-end">
          <button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            Tambah promo
          </button>
        </div>

        {loadError ? (
          <ErrorState message={loadError} onRetry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            Belum ada promo. Tambahkan diskon otomatis atau voucher.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Nama</th>
                  <th className="px-4 py-2.5">Jenis</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Jadwal</th>
                  <th className="px-4 py-2.5">Potongan</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((p) => (
                  <tr key={p.id} className="transition hover:bg-subtle">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{p.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        {p.code ? (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                            Voucher: {p.code}
                          </span>
                        ) : (
                          <span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-ink-muted">
                            Otomatis
                          </span>
                        )}
                        {!p.isActive && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
                            Nonaktif
                          </span>
                        )}
                        {p.minSpend > 0 && (
                          <span className="text-xs text-ink-faint">min {formatRupiah(p.minSpend)}</span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-muted">{KIND_LABEL[p.kind]}</td>
                    <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">
                      {scheduleSummary(p)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold tabular-nums">{valueSummary(p)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => {
                            setEditing(p);
                            setFormOpen(true);
                          }}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:bg-subtle"
                        >
                          Ubah
                        </button>
                        <button
                          onClick={() => setConfirmDelete(p)}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen && (
        <PromoFormDialog
          editing={editing}
          variants={variants}
          onClose={() => setFormOpen(false)}
          onDone={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}
      {confirmDelete && (
        <Modal
          title="Hapus promo?"
          onClose={() => setConfirmDelete(null)}
          onSubmit={(e) => {
            e.preventDefault();
            doDelete();
          }}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium transition hover:bg-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700"
              >
                Hapus
              </button>
            </>
          }
        >
          <p className="text-sm text-ink-muted">
            Promo <span className="font-semibold text-ink">{confirmDelete.name}</span> akan dihapus
            permanen.
          </p>
        </Modal>
      )}
    </div>
  );
}

function PromoFormDialog({
  editing,
  variants,
  onClose,
  onDone,
}: {
  editing: Promo | null;
  variants: VariantOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [kind, setKind] = useState<PromoKind>(editing?.kind ?? "ORDER_PERCENT");
  const [value, setValue] = useState(editing ? String(editing.value) : "");
  const [buyVariantId, setBuyVariantId] = useState(editing?.buyVariantId ?? "");
  const [buyQty, setBuyQty] = useState(editing?.buyQty ? String(editing.buyQty) : "2");
  const [getVariantId, setGetVariantId] = useState(editing?.getVariantId ?? "");
  const [getQty, setGetQty] = useState(editing?.getQty ? String(editing.getQty) : "1");
  const [getDiscountPct, setGetDiscountPct] = useState(
    editing?.getDiscountPct != null ? String(editing.getDiscountPct) : "100",
  );
  const [minSpend, setMinSpend] = useState(editing?.minSpend ? String(editing.minSpend) : "");
  const [maxDiscount, setMaxDiscount] = useState(
    editing?.maxDiscount ? String(editing.maxDiscount) : "",
  );
  const [isVoucher, setIsVoucher] = useState(!!editing?.code);
  const [code, setCode] = useState(editing?.code ?? "");
  const [startDate, setStartDate] = useState(editing?.startDate ?? "");
  const [endDate, setEndDate] = useState(editing?.endDate ?? "");
  const [days, setDays] = useState<number[]>(editing?.daysOfWeek ?? []);
  const [startTime, setStartTime] = useState(editing?.startTime ?? "");
  const [endTime, setEndTime] = useState(editing?.endTime ?? "");
  const [priority, setPriority] = useState(editing?.priority ? String(editing.priority) : "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function toggleDay(d: number) {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  }

  const isBxgy = kind === "BUY_X_GET_Y";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const val = Number(value) || 0;
    if (!name.trim()) {
      setErr("Nama wajib diisi");
      return;
    }
    if (isBxgy) {
      if (!buyVariantId || !getVariantId) {
        setErr("Pilih barang beli & barang hadiah");
        return;
      }
      if (!(Number(buyQty) > 0) || !(Number(getQty) > 0)) {
        setErr("Jumlah beli & dapat harus lebih dari nol");
        return;
      }
    } else {
      if (val <= 0) {
        setErr("Nilai promo harus lebih dari nol");
        return;
      }
      if (kind === "ORDER_PERCENT" && val > 100) {
        setErr("Diskon persen maksimal 100%");
        return;
      }
    }
    if (isVoucher && !code.trim()) {
      setErr("Kode voucher wajib diisi");
      return;
    }
    if (startTime && !endTime) {
      setErr("Isi jam selesai happy hour");
      return;
    }
    setBusy(true);
    setErr(null);
    const payload = {
      name: name.trim(),
      kind,
      value: isBxgy ? 0 : val,
      minSpend: Number(minSpend) || 0,
      maxDiscount: kind === "ORDER_PERCENT" ? Number(maxDiscount) || 0 : 0,
      code: isVoucher ? code.trim() : null,
      startDate: startDate || null,
      endDate: endDate || null,
      daysOfWeek: days,
      startTime: startTime || null,
      endTime: endTime || null,
      priority: Number(priority) || 0,
      isActive,
      buyVariantId: isBxgy ? buyVariantId : null,
      buyQty: isBxgy ? Number(buyQty) || 0 : 0,
      getVariantId: isBxgy ? getVariantId : null,
      getQty: isBxgy ? Number(getQty) || 0 : 0,
      getDiscountPct: isBxgy ? Math.min(100, Number(getDiscountPct) || 0) : 0,
    };
    try {
      const repo = await getRepo();
      if (editing) await repo.updatePromo({ id: editing.id, ...payload });
      else await repo.createPromo(payload);
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Gagal menyimpan");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? "Ubah promo" : "Tambah promo"}
      size="lg"
      onClose={onClose}
      busy={busy}
      onSubmit={submit}
      footer={<ModalFooter pending={busy} onClose={onClose} label="Simpan" />}
    >
      <div className="space-y-3">
        <Field label="Nama promo *">
          <Input value={name} onChange={setName} autoFocus placeholder="mis. Diskon Akhir Pekan" />
        </Field>

        <Field label="Jenis">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as PromoKind)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="ORDER_PERCENT">Diskon persen (%)</option>
            <option value="ORDER_AMOUNT">Potongan nominal (Rp)</option>
            <option value="BUY_X_GET_Y">Beli X dapat Y (BXGY)</option>
          </select>
        </Field>

        {isBxgy ? (
          <div className="rounded-xl border border-line bg-card p-3">
            <p className="mb-2 text-xs font-semibold text-ink-muted">Aturan beli → dapat</p>
            {variants.length === 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Belum ada varian produk untuk dipilih.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                  <Field label="Barang dibeli">
                    <select
                      value={buyVariantId}
                      onChange={(e) => setBuyVariantId(e.target.value)}
                      className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    >
                      <option value="">Pilih barang…</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Jumlah beli">
                    <input
                      value={buyQty}
                      onChange={(e) => setBuyQty(e.target.value.replace(/[^\d]/g, ""))}
                      inputMode="numeric"
                      className="h-[42px] w-20 rounded-lg border border-line bg-subtle px-3 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    />
                  </Field>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                  <Field label="Barang hadiah">
                    <select
                      value={getVariantId}
                      onChange={(e) => setGetVariantId(e.target.value)}
                      className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    >
                      <option value="">Pilih barang…</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Jumlah dapat">
                    <input
                      value={getQty}
                      onChange={(e) => setGetQty(e.target.value.replace(/[^\d]/g, ""))}
                      inputMode="numeric"
                      className="h-[42px] w-20 rounded-lg border border-line bg-subtle px-3 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    />
                  </Field>
                  <Field label="Diskon (%)">
                    <input
                      value={getDiscountPct}
                      onChange={(e) =>
                        setGetDiscountPct(e.target.value.replace(/[^\d]/g, "").slice(0, 3))
                      }
                      inputMode="numeric"
                      className="h-[42px] w-20 rounded-lg border border-line bg-subtle px-3 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                    />
                  </Field>
                </div>
                <p className="mt-2 text-xs text-ink-faint">
                  100% = hadiah gratis. Bila barang beli &amp; hadiah sama, tiap (beli+dapat) unit
                  memicu potongan.
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={kind === "ORDER_PERCENT" ? "Persen (%)" : "Nominal (Rp)"}>
              <input
                value={value}
                onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ""))}
                inputMode="numeric"
                placeholder={kind === "ORDER_PERCENT" ? "mis. 10" : "mis. 5000"}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
            {kind === "ORDER_PERCENT" && (
              <Field label="Batas potongan (opsional)">
                <input
                  value={maxDiscount}
                  onChange={(e) => setMaxDiscount(e.target.value.replace(/[^\d]/g, ""))}
                  inputMode="numeric"
                  placeholder="tanpa batas"
                  className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                />
              </Field>
            )}
          </div>
        )}

        <Field label="Minimal belanja (opsional)">
          <input
            value={minSpend}
            onChange={(e) => setMinSpend(e.target.value.replace(/[^\d]/g, ""))}
            inputMode="numeric"
            placeholder="0"
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          />
        </Field>

        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={isVoucher} onChange={(e) => setIsVoucher(e.target.checked)} />
          Pakai kode voucher (jika tidak, promo berlaku otomatis)
        </label>
        {isVoucher && (
          <Field label="Kode voucher *">
            <Input value={code} onChange={(v) => setCode(v.toUpperCase())} placeholder="mis. HEMAT25" />
          </Field>
        )}

        <div className="rounded-xl border border-line bg-card p-3">
          <p className="mb-2 text-xs font-semibold text-ink-muted">Jadwal (opsional)</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mulai tanggal">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
            <Field label="Sampai tanggal">
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
          </div>
          <div className="mt-3">
            <p className="mb-1 text-xs text-ink-muted">Hari berlaku (kosong = semua hari)</p>
            <div className="flex flex-wrap gap-1.5">
              {DAY_LABELS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(i)}
                  className={[
                    "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                    days.includes(i)
                      ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300"
                      : "border-line text-ink-muted hover:bg-subtle",
                  ].join(" ")}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Jam mulai (happy hour)">
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
            <Field label="Jam selesai">
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
              />
            </Field>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Prioritas (promo otomatis)">
            <input
              value={priority}
              onChange={(e) => setPriority(e.target.value.replace(/[^\d]/g, ""))}
              inputMode="numeric"
              placeholder="0"
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-right tabular-nums text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 self-end py-2 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Aktif
          </label>
        </div>
      </div>
      {err && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
          {err}
        </p>
      )}
    </Modal>
  );
}
