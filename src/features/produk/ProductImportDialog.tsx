import { useRef, useState } from "react";
import { getRepo } from "@/data/repo";
import { parseCSV, toCSV, downloadText } from "@/domain/csv";
import { formatRupiah } from "@/domain/format";
import { Modal } from "@/components";

/** Satu baris produk hasil parse CSV (siap dibuat). */
type ImportRow = {
  line: number;
  name: string;
  categoryName: string;
  sku: string;
  barcode: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  openingStock: number;
  minStock: number;
  error: string | null;
};

type Skipped = { line: number; name: string; reason: string };
type Phase = "pick" | "preview" | "done";

// Header kanonik → field. Dinormalkan (lowercase, spasi→_), beberapa alias diterima.
const HEADER_MAP: Record<string, keyof ImportRow> = {
  nama: "name",
  name: "name",
  produk: "name",
  kategori: "categoryName",
  category: "categoryName",
  sku: "sku",
  barcode: "barcode",
  satuan: "unit",
  unit: "unit",
  harga_beli: "costPrice",
  harga_pokok: "costPrice",
  hpp: "costPrice",
  cost: "costPrice",
  harga_jual: "sellPrice",
  harga: "sellPrice",
  sell: "sellPrice",
  price: "sellPrice",
  stok: "openingStock",
  stok_awal: "openingStock",
  stock: "openingStock",
  stok_min: "minStock",
  stok_minimum: "minStock",
  minstock: "minStock",
  min: "minStock",
};

const TEMPLATE: (string | number)[][] = [
  ["nama", "kategori", "sku", "barcode", "satuan", "harga_beli", "harga_jual", "stok", "stok_min"],
  ["Kopi Sachet", "Minuman", "KOP-001", "8991234567890", "pcs", 1500, 2500, 100, 10],
  ["Gula Pasir 1kg", "Sembako", "GUL-1K", "", "pcs", 12000, 15000, 50, 5],
];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "_");
/** Angka Rupiah/stok sebagai bilangan bulat (abaikan "Rp", titik/koma ribuan). */
const toInt = (s: string) => {
  const n = parseInt(String(s).replace(/[^\d-]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
};

export function ProductImportDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ created: number; skipped: Skipped[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const valid = rows.filter((r) => !r.error);
  const invalid = rows.length - valid.length;

  async function onFile(file: File) {
    setParseError(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      const grid = parseCSV(text);
      if (grid.length < 2) {
        setParseError("File kosong atau hanya berisi header.");
        return;
      }
      const header = grid[0].map(norm);
      const col: Partial<Record<keyof ImportRow, number>> = {};
      header.forEach((h, i) => {
        const field = HEADER_MAP[h];
        if (field && col[field] === undefined) col[field] = i;
      });
      if (col.name === undefined) {
        setParseError("Kolom 'nama' tidak ditemukan pada header.");
        return;
      }
      const get = (r: string[], f: keyof ImportRow) =>
        col[f] !== undefined ? (r[col[f] as number] ?? "").trim() : "";

      const parsed: ImportRow[] = grid.slice(1).map((r, idx) => {
        const name = get(r, "name");
        const sellPrice = toInt(get(r, "sellPrice"));
        let error: string | null = null;
        if (!name) error = "Nama kosong";
        return {
          line: idx + 2, // +1 header, +1 ke basis-1
          name,
          categoryName: get(r, "categoryName"),
          sku: get(r, "sku"),
          barcode: get(r, "barcode"),
          unit: get(r, "unit") || "pcs",
          costPrice: toInt(get(r, "costPrice")),
          sellPrice,
          openingStock: toInt(get(r, "openingStock")),
          minStock: col.minStock !== undefined ? toInt(get(r, "minStock")) : 5,
          error,
        };
      });
      setRows(parsed);
      setPhase("preview");
    } catch {
      setParseError("Gagal membaca file. Pastikan format CSV (UTF-8).");
    }
  }

  async function commit() {
    setBusy(true);
    setProgress(0);
    const skipped: Skipped[] = [];
    let created = 0;
    try {
      const repo = await getRepo();
      for (let i = 0; i < valid.length; i++) {
        const r = valid[i];
        try {
          await repo.createProduct({
            name: r.name,
            categoryName: r.categoryName || undefined,
            sku: r.sku || undefined,
            barcode: r.barcode || undefined,
            unit: r.unit || undefined,
            costPrice: r.costPrice,
            sellPrice: r.sellPrice,
            openingStock: r.openingStock,
            minStock: r.minStock,
          });
          created++;
        } catch (e) {
          skipped.push({
            line: r.line,
            name: r.name,
            reason: e instanceof Error ? e.message : "Gagal",
          });
        }
        setProgress(i + 1);
      }
      setResult({ created, skipped });
      setPhase("done");
      if (created > 0) onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Impor Produk (CSV)"
      subtitle="Tambah banyak produk sekaligus dari file CSV"
      onClose={onClose}
      size="lg"
      busy={busy}
    >
      {phase === "pick" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-subtle p-4 text-sm text-ink-muted">
            <p className="font-medium text-ink">Langkah:</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>Unduh template, isi di Excel/Spreadsheet, simpan sebagai CSV (UTF-8).</li>
              <li>Pilih file CSV di bawah untuk pratinjau sebelum impor.</li>
            </ol>
            <p className="mt-2">
              Kolom: <b>nama</b> (wajib), kategori, sku, barcode, satuan, harga_beli,
              harga_jual, stok, stok_min. Baris dengan SKU/barcode yang sudah ada akan
              dilewati.
            </p>
          </div>

          <button
            type="button"
            onClick={() => downloadText("template-produk.csv", toCSV(TEMPLATE))}
            className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
          >
            Unduh template CSV
          </button>

          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = ""; // izinkan pilih file sama lagi
              }}
              className="block w-full cursor-pointer rounded-xl border border-dashed border-line bg-card px-4 py-6 text-center text-sm text-ink-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:border-brand-400"
            />
            {parseError && (
              <p role="alert" className="mt-2 text-sm font-medium text-red-600">
                {parseError}
              </p>
            )}
          </div>
        </div>
      )}

      {phase === "preview" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-ink-muted">
              <b className="text-ink">{fileName}</b> · {rows.length} baris ·{" "}
              <span className="font-semibold text-emerald-600">{valid.length} valid</span>
              {invalid > 0 && (
                <>
                  {" · "}
                  <span className="font-semibold text-red-600">{invalid} dilewati</span>
                </>
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                setRows([]);
                setPhase("pick");
              }}
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:bg-subtle"
            >
              Pilih file lain
            </button>
          </div>

          <div className="max-h-[48vh] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Nama</th>
                  <th className="px-3 py-2 font-semibold">Kategori</th>
                  <th className="px-3 py-2 font-semibold">SKU</th>
                  <th className="px-3 py-2 text-right font-semibold">Harga jual</th>
                  <th className="px-3 py-2 text-right font-semibold">Stok</th>
                  <th className="px-3 py-2 text-right font-semibold">Min</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 200).map((r) => (
                  <tr key={r.line} className={r.error ? "bg-red-50 dark:bg-red-950/30" : ""}>
                    <td className="px-3 py-1.5 tabular-nums text-ink-faint">{r.line}</td>
                    <td className="px-3 py-1.5 font-medium">
                      {r.name || <span className="italic text-red-600">{r.error}</span>}
                    </td>
                    <td className="px-3 py-1.5 text-ink-muted">{r.categoryName || "–"}</td>
                    <td className="px-3 py-1.5 tabular-nums text-ink-muted">{r.sku || "–"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {formatRupiah(r.sellPrice)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-ink-muted">
                      {r.openingStock}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-ink-muted">
                      {r.minStock}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 200 && (
            <p className="text-xs text-ink-faint">Menampilkan 200 baris pertama untuk pratinjau.</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-line px-5 py-2.5 text-sm font-medium transition hover:bg-subtle"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={commit}
              disabled={busy || valid.length === 0}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              {busy ? `Mengimpor… ${progress}/${valid.length}` : `Impor ${valid.length} produk`}
            </button>
          </div>
        </div>
      )}

      {phase === "done" && result && (
        <div className="space-y-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
            <p className="font-semibold text-emerald-700 dark:text-emerald-300">
              {result.created} produk berhasil diimpor.
            </p>
            {result.skipped.length > 0 && (
              <p className="mt-1 text-ink-muted">{result.skipped.length} baris dilewati.</p>
            )}
          </div>

          {result.skipped.length > 0 && (
            <div className="max-h-[36vh] overflow-auto rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                    <th className="px-3 py-2 font-semibold">#</th>
                    <th className="px-3 py-2 font-semibold">Nama</th>
                    <th className="px-3 py-2 font-semibold">Alasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.skipped.map((s) => (
                    <tr key={s.line}>
                      <td className="px-3 py-1.5 tabular-nums text-ink-faint">{s.line}</td>
                      <td className="px-3 py-1.5 font-medium">{s.name}</td>
                      <td className="px-3 py-1.5 text-ink-muted">{s.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
            >
              Selesai
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
