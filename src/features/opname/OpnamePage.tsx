import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { useAuth } from "@/app/auth";
import type { ProductWithVariants } from "@/domain/types";
import { Field, Input, Pagination, ErrorState, ArrowLeftIcon, XIcon } from "@/components";

function fmtAt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type FlatVariant = {
  variantId: string;
  label: string;
  sku: string | null;
  unitName: string;
  systemQty: number;
};

type OpnameLine = {
  variantId: string;
  name: string;
  unitName: string;
  systemQty: number;
  counted: string;
};

function flatten(catalog: ProductWithVariants[]): FlatVariant[] {
  const out: FlatVariant[] = [];
  for (const p of catalog) {
    if (!p.isActive) continue;
    for (const v of p.variants) {
      if (!v.isActive) continue;
      const label =
        v.variantName && v.variantName !== "Default" ? `${p.name} – ${v.variantName}` : p.name;
      out.push({ variantId: v.id, label, sku: v.sku, unitName: p.unit, systemQty: v.stock });
    }
  }
  return out;
}

export function OpnamePage() {
  const { user } = useAuth();
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const r = await getRepo();
    const [catalog, opnames] = await Promise.all([r.listCatalog(), r.listOpnames(100)]);
    return { catalog, opnames };
  });
  const catalog = data?.catalog ?? [];
  const opnames = data?.opnames ?? [];

  const [mode, setMode] = useState<"list" | "new">("list");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const filteredOpnames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return opnames;
    return opnames.filter(
      (o) => o.number.toLowerCase().includes(q) || (o.note?.toLowerCase().includes(q) ?? false),
    );
  }, [opnames, query]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filteredOpnames, query, 10);

  if (mode === "new") {
    return (
      <OpnameForm
        catalog={catalog}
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
        <h1 className="text-xl font-bold">Stok Opname</h1>
        <p className="text-sm text-ink-muted">Hitung fisik stok &amp; sesuaikan selisih ke sistem</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari no. opname / catatan…"
            className="min-w-[200px] flex-1 rounded-xl border border-line bg-subtle px-4 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          />
          <button
            onClick={() => {
              setError(null);
              setNotice(null);
              setMode("new");
            }}
            className="shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            + Opname Baru
          </button>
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
                <th className="px-4 py-3 font-semibold">No. Opname</th>
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 text-right font-semibold">Dihitung</th>
                <th className="px-4 py-3 text-right font-semibold">Selisih (baris)</th>
                <th className="px-4 py-3 text-right font-semibold">Net</th>
                <th className="px-4 py-3 font-semibold">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={6} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : opnames.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Belum ada sesi opname. Klik “+ Opname Baru”.
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-faint">
                    Tidak ada opname cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                pageRows.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 font-medium tabular-nums">{o.number}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted tabular-nums">
                      {fmtAt(o.at)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-muted">{o.itemCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{o.changed}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        o.netDiff === 0
                          ? "text-ink-muted"
                          : o.netDiff > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {o.netDiff > 0 ? "+" : ""}
                      {o.netDiff}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{o.note ?? "–"}</td>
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
          unit="sesi"
        />
      </div>

      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </div>
  );
}

function OpnameForm({
  catalog,
  cashierId,
  onCancel,
  onSaved,
  onError,
  error,
}: {
  catalog: ProductWithVariants[];
  cashierId?: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
  onError: (msg: string | null) => void;
  error: string | null;
}) {
  const flat = useMemo(() => flatten(catalog), [catalog]);

  const [lines, setLines] = useState<OpnameLine[]>([]);
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);

  const present = useMemo(() => new Set(lines.map((l) => l.variantId)), [lines]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return flat
      .filter(
        (f) =>
          !present.has(f.variantId) &&
          (f.label.toLowerCase().includes(q) || (f.sku?.toLowerCase().includes(q) ?? false)),
      )
      .slice(0, 8);
  }, [flat, search, present]);

  function toLine(f: FlatVariant): OpnameLine {
    return {
      variantId: f.variantId,
      name: f.label,
      unitName: f.unitName,
      systemQty: f.systemQty,
      counted: String(f.systemQty),
    };
  }

  function loadAll() {
    setLines(flat.map(toLine));
  }

  function addOne(f: FlatVariant) {
    setLines((prev) => (prev.some((l) => l.variantId === f.variantId) ? prev : [...prev, toLine(f)]));
    setSearch("");
  }

  const summary = useMemo(() => {
    let changed = 0;
    let net = 0;
    for (const l of lines) {
      const d = (Number(l.counted) || 0) - l.systemQty;
      if (d !== 0) changed += 1;
      net += d;
    }
    return { changed, net };
  }, [lines]);

  async function submit() {
    onError(null);
    if (!lines.length) {
      onError("Tambahkan barang untuk dihitung");
      return;
    }
    setPending(true);
    try {
      const repo = await getRepo();
      const res = await repo.postOpname({
        note: note || undefined,
        userId: cashierId,
        items: lines.map((l) => ({ variantId: l.variantId, countedQty: Number(l.counted) || 0 })),
      });
      onSaved(`Opname ${res.number} tersimpan · ${res.changed} baris disesuaikan.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan opname");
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
          <h1 className="text-xl font-bold">Opname Baru</h1>
          <p className="text-sm text-ink-muted">Isi hitungan fisik; selisih langsung menyesuaikan stok saat disimpan</p>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-5">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <Field label="Catatan (opsional)">
              <Input value={note} onChange={setNote} placeholder="mis. opname rutin akhir bulan" />
            </Field>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
          >
            Muat semua produk
          </button>
        </div>

        <div className="relative mb-3">
          <Field label="Tambah barang satuan">
            <Input value={search} onChange={setSearch} placeholder="Cari nama / SKU…" />
          </Field>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-card shadow-pop">
              {matches.map((m) => (
                <li key={m.variantId}>
                  <button
                    type="button"
                    onClick={() => addOne(m)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-ink-faint tabular-nums">
                      stok {m.systemQty} {m.unitName}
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
                <th className="px-3 py-2.5 text-right font-semibold">Stok sistem</th>
                <th className="px-3 py-2.5 text-right font-semibold">Hitung fisik</th>
                <th className="px-3 py-2.5 text-right font-semibold">Selisih</th>
                <th className="px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-ink-faint">
                    Belum ada barang. “Muat semua produk” atau cari &amp; tambah.
                  </td>
                </tr>
              ) : (
                lines.map((l) => {
                  const diff = (Number(l.counted) || 0) - l.systemQty;
                  return (
                    <tr key={l.variantId}>
                      <td className="px-3 py-2 font-medium">{l.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                        {l.systemQty} {l.unitName}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          value={l.counted}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.variantId === l.variantId ? { ...x, counted: e.target.value } : x,
                              ),
                            )
                          }
                          inputMode="numeric"
                          className="h-9 w-20 rounded-lg border border-line bg-subtle px-2 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card"
                        />
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold tabular-nums ${
                          diff === 0
                            ? "text-ink-faint"
                            : diff > 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {diff > 0 ? "+" : ""}
                        {diff}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))
                          }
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            {lines.length} baris · <b className="text-ink">{summary.changed}</b> berselisih · net{" "}
            <b
              className={
                summary.net === 0
                  ? "text-ink"
                  : summary.net > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
              }
            >
              {summary.net > 0 ? "+" : ""}
              {summary.net}
            </b>
          </p>
          <div className="flex gap-2">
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
              {pending ? "Menyimpan…" : "Simpan & Sesuaikan"}
            </button>
          </div>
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
