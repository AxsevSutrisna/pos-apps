import { useEffect, useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { useAuth } from "@/app/auth";
import type { ProductUnit, ProductWithVariants, Warehouse } from "@/domain/types";
import { Field, Input, Modal, Pagination, ErrorState, ArrowLeftIcon, XIcon } from "@/components";

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function baseUnits(p: ProductWithVariants): ProductUnit[] {
  return p.units.length ? p.units : [{ id: "base", name: p.unit, factor: 1, isBase: true }];
}

export function TransferPage() {
  const { user } = useAuth();
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const r = await getRepo();
    const [transfers, warehouses, catalog] = await Promise.all([
      r.listTransfers(100),
      r.listWarehouses(),
      r.listCatalog(),
    ]);
    return { transfers, warehouses, catalog };
  });
  const transfers = data?.transfers ?? [];
  const warehouses = data?.warehouses ?? [];
  const catalog = data?.catalog ?? [];

  const [mode, setMode] = useState<"list" | "new">("list");
  const [showGudang, setShowGudang] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const filteredTransfers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return transfers;
    return transfers.filter(
      (t) =>
        t.number.toLowerCase().includes(q) ||
        (t.fromName?.toLowerCase().includes(q) ?? false) ||
        (t.toName?.toLowerCase().includes(q) ?? false) ||
        (t.note?.toLowerCase().includes(q) ?? false),
    );
  }, [transfers, query]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filteredTransfers, query, 10);

  if (mode === "new") {
    return (
      <TransferForm
        catalog={catalog}
        warehouses={warehouses}
        cashierId={user?.id}
        onCancel={() => setMode("list")}
        onSaved={(msg) => {
          setMode("list");
          setNotice(msg);
          reload();
        }}
        onError={setError}
        error={error}
      />
    );
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Transfer Gudang</h1>
        <p className="text-sm text-ink-muted">Pindahkan stok antar gudang (stok global &amp; HPP tetap)</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari no. transfer / gudang / catatan…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <div className="flex gap-2">
            <button
              onClick={() => {
                setError(null);
                setShowGudang(true);
              }}
              className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
            >
              Kelola Gudang
            </button>
            <button
              onClick={() => {
                setError(null);
                setNotice(null);
                if (warehouses.length < 2) {
                  setError("Butuh minimal 2 gudang. Tambah dulu lewat Kelola Gudang.");
                  return;
                }
                setMode("new");
              }}
              className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              + Transfer Baru
            </button>
          </div>
        </div>

        {notice && (
          <p className="mb-3 rounded-lg bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            {notice}
          </p>
        )}

        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">No. Transfer</th>
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Dari → Ke</th>
                <th className="px-4 py-3 text-right font-semibold">Baris</th>
                <th className="px-4 py-3 font-semibold">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={5} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : transfers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Belum ada transfer.
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada transfer cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                pageRows.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-medium tabular-nums">{t.number}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                      {fmtAt(t.at)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-ink">{t.fromName ?? "–"}</span>
                      <span className="mx-1 text-ink-faint">→</span>
                      <span className="text-ink">{t.toName ?? "–"}</span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-muted">{t.itemCount}</td>
                    <td className="px-4 py-3 text-ink-muted">{t.note ?? "–"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          unit="transfer"
        />
      </div>

      {showGudang && (
        <GudangDialog
          warehouses={warehouses}
          onClose={() => setShowGudang(false)}
          onChanged={reload}
          onError={setError}
        />
      )}

      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </div>
  );
}

// ---- Form transfer ----

type Pick = {
  variantId: string;
  label: string;
  sku: string | null;
  units: ProductUnit[];
  baseUnitName: string;
};

type Line = {
  key: string;
  variantId: string;
  name: string;
  units: ProductUnit[];
  baseUnitName: string;
  unitName: string;
  unitFactor: number;
  qty: string;
};

function TransferForm({
  catalog,
  warehouses,
  cashierId,
  onCancel,
  onSaved,
  onError,
  error,
}: {
  catalog: ProductWithVariants[];
  warehouses: Warehouse[];
  cashierId?: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
  onError: (msg: string | null) => void;
  error: string | null;
}) {
  const picks = useMemo<Pick[]>(() => {
    const out: Pick[] = [];
    for (const p of catalog) {
      if (!p.isActive) continue;
      for (const v of p.variants) {
        if (!v.isActive) continue;
        const label =
          v.variantName && v.variantName !== "Default" ? `${p.name} – ${v.variantName}` : p.name;
        out.push({ variantId: v.id, label, sku: v.sku, units: baseUnits(p), baseUnitName: p.unit });
      }
    }
    return out;
  }, [catalog]);

  const [fromId, setFromId] = useState<string>(
    warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "",
  );
  const [toId, setToId] = useState<string>("");
  const [srcStock, setSrcStock] = useState<Map<string, number>>(new Map());
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);

  // Muat saldo gudang asal saat 'from' berubah.
  useEffect(() => {
    let alive = true;
    if (!fromId) {
      setSrcStock(new Map());
      return;
    }
    getRepo()
      .then((r) => r.stockByWarehouse(fromId))
      .then((rows) => {
        if (alive) setSrcStock(new Map(rows.map((x) => [x.variantId, x.stock])));
      });
    return () => {
      alive = false;
    };
  }, [fromId]);

  const present = useMemo(() => new Set(lines.map((l) => l.variantId)), [lines]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return picks
      .filter(
        (p) =>
          !present.has(p.variantId) &&
          (p.label.toLowerCase().includes(q) || (p.sku?.toLowerCase().includes(q) ?? false)),
      )
      .slice(0, 8);
  }, [picks, search, present]);

  function addLine(p: Pick) {
    const base = p.units.find((u) => u.isBase) ?? p.units[0];
    setLines((prev) => [
      ...prev,
      {
        key: `${p.variantId}-${Date.now()}`,
        variantId: p.variantId,
        name: p.label,
        units: p.units,
        baseUnitName: p.baseUnitName,
        unitName: base.name,
        unitFactor: base.factor,
        qty: "1",
      },
    ]);
    setSearch("");
  }

  function changeUnit(key: string, unitName: string) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const u = l.units.find((x) => x.name === unitName) ?? l.units[0];
        return { ...l, unitName: u.name, unitFactor: u.factor };
      }),
    );
  }

  async function submit() {
    onError(null);
    if (!toId) {
      onError("Pilih gudang tujuan");
      return;
    }
    if (!lines.length) {
      onError("Tambahkan minimal satu barang");
      return;
    }
    setPending(true);
    try {
      const repo = await getRepo();
      const res = await repo.createTransfer({
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        note: note || undefined,
        userId: cashierId,
        items: lines.map((l) => ({
          variantId: l.variantId,
          qty: Number(l.qty) || 0,
          unitName: l.unitName,
          unitFactor: l.unitFactor,
        })),
      });
      onSaved(`Transfer ${res.number} tersimpan.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan transfer");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-panel px-6 py-4">
        <button
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Kembali
        </button>
        <div>
          <h1 className="text-xl font-bold">Transfer Baru</h1>
          <p className="text-sm text-ink-muted">Pindahkan stok dari gudang asal ke gudang tujuan</p>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-5">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Field label="Dari gudang">
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ke gudang">
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
            >
              <option value="">Pilih…</option>
              {warehouses
                .filter((w) => w.id !== fromId)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Catatan (opsional)">
            <Input value={note} onChange={setNote} placeholder="mis. isi ulang etalase" />
          </Field>
        </div>

        <div className="relative mb-3">
          <Field label="Tambah barang">
            <Input value={search} onChange={setSearch} placeholder="Cari nama / SKU…" />
          </Field>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-card shadow-pop">
              {matches.map((m) => (
                <li key={m.variantId}>
                  <button
                    type="button"
                    onClick={() => addLine(m)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-ink-faint tabular-nums">
                      tersedia {srcStock.get(m.variantId) ?? 0} {m.baseUnitName}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="max-h-[60vh] overflow-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-3 py-2.5 font-semibold">Barang</th>
                <th className="px-3 py-2.5 font-semibold">Satuan</th>
                <th className="px-3 py-2.5 text-right font-semibold">Tersedia (asal)</th>
                <th className="px-3 py-2.5 text-right font-semibold">Qty pindah</th>
                <th className="px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-ink-faint">
                    Belum ada barang. Cari &amp; tambah di atas.
                  </td>
                </tr>
              ) : (
                lines.map((l) => {
                  const avail = srcStock.get(l.variantId) ?? 0;
                  const baseQty = (Number(l.qty) || 0) * l.unitFactor;
                  const over = baseQty > avail;
                  return (
                    <tr key={l.key}>
                      <td className="px-3 py-2 font-medium">{l.name}</td>
                      <td className="px-3 py-2">
                        {l.units.length > 1 ? (
                          <select
                            value={l.unitName}
                            onChange={(e) => changeUnit(l.key, e.target.value)}
                            className="rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
                          >
                            {l.units.map((u) => (
                              <option key={u.id} value={u.name}>
                                {u.name}
                                {u.factor > 1 ? ` (${u.factor})` : ""}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-ink-muted">{l.unitName}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                        {avail} {l.baseUnitName}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          value={l.qty}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.key === l.key ? { ...x, qty: e.target.value } : x,
                              ),
                            )
                          }
                          inputMode="numeric"
                          className={`h-9 w-20 rounded-lg border bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:bg-card ${
                            over ? "border-red-500 text-red-600" : "border-line focus:border-brand-500"
                          }`}
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          aria-label={`Hapus ${l.name}`}
                        >
                          <XIcon className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-xl border border-line px-5 py-2.5 text-sm font-medium transition hover:bg-subtle"
          >
            Batal
          </button>
          <button
            onClick={submit}
            disabled={pending || lines.length === 0}
            className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            {pending ? "Menyimpan…" : "Simpan Transfer"}
          </button>
        </div>

        {error && (
          <p className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

// ---- Dialog: kelola gudang ----

function GudangDialog({
  warehouses,
  onClose,
  onChanged,
  onError,
}: {
  warehouses: Warehouse[];
  onClose: () => void;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [list, setList] = useState<Warehouse[]>(warehouses);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const id = await repo.createWarehouse(name.trim());
      setList((prev) => [...prev, { id, name: name.trim(), isDefault: false, isActive: true }]);
      setName("");
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menambah gudang");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title="Kelola Gudang"
      subtitle="Lokasi penyimpanan stok"
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
        >
          Selesai
        </button>
      }
    >
      <div className="space-y-3">
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {list.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <span className="font-medium">{w.name}</span>
              {w.isDefault && (
                <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                  default
                </span>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Gudang baru">
              <Input value={name} onChange={setName} placeholder="mis. Gudang Belakang" required />
            </Field>
          </div>
          <button
            type="submit"
            disabled={pending}
            className="h-[42px] shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            Tambah
          </button>
        </form>
      </div>
    </Modal>
  );
}
