import { useMemo, useState, type ReactNode } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import {
  DEFAULT_RECEIPT_CONFIG,
  type ReceiptConfig,
  type ReceiptSectionKey,
  type StoreInfo,
} from "@/domain/types";
import { receiptRows, type ReceiptData, type ReceiptRow } from "@/domain/receipt";
import { ErrorState } from "@/components";

const SECTION_LABEL: Record<ReceiptSectionKey, string> = {
  logo: "Logo",
  header: "Header (nama & info toko)",
  info: "Info transaksi",
  items: "Daftar item",
  totals: "Ringkasan & total",
  footer: "Footer",
};

/** Data contoh untuk pratinjau (tidak disimpan) — menggambarkan transaksi nyata. */
function sampleData(store: StoreInfo): ReceiptData {
  return {
    store,
    number: "INV-20261201-017",
    at: new Date(),
    cashier: "Andi",
    items: [
      { name: "Kopi Susu Gula Aren", qty: 2, price: 18000, lineTotal: 36000 },
      { name: "Roti Bakar Coklat Keju", qty: 1, price: 15000, lineTotal: 15000 },
      { name: "Air Mineral 600ml", qty: 3, price: 4000, lineTotal: 12000 },
    ],
    subtotal: 63000,
    discount: 3000,
    tax: 6300,
    total: 66300,
    payments: [{ method: "Tunai", amount: 100000 }],
    paid: 100000,
    change: 33700,
  };
}

export function StrukPage() {
  const { data, loading, reload, error } = useAsyncData(async () => {
    const r = await getRepo();
    const [cfg, store] = await Promise.all([r.getReceiptConfig(), r.getStore()]);
    return { cfg, store };
  });

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Desain Struk</h1>
        <p className="text-sm text-ink-muted">
          Atur isi &amp; tata letak struk, lihat hasilnya langsung di pratinjau
        </p>
      </header>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading || !data ? (
        <p className="py-16 text-center text-ink-faint">Memuat…</p>
      ) : (
        <Designer initialCfg={data.cfg} store={data.store} />
      )}
    </div>
  );
}

function Designer({ initialCfg, store }: { initialCfg: ReceiptConfig; store: StoreInfo }) {
  const [cfg, setCfg] = useState<ReceiptConfig>(initialCfg);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const rows = useMemo(() => receiptRows(sampleData(store), cfg), [cfg, store]);

  const set = <K extends keyof ReceiptConfig>(key: K, value: ReceiptConfig[K]) =>
    setCfg((c) => ({ ...c, [key]: value }));
  const setShow = (key: keyof ReceiptConfig["show"], value: boolean) =>
    setCfg((c) => ({ ...c, show: { ...c.show, [key]: value } }));
  const setLabel = (key: keyof ReceiptConfig["labels"], value: string) =>
    setCfg((c) => ({ ...c, labels: { ...c.labels, [key]: value } }));

  function move(idx: number, dir: -1 | 1) {
    setCfg((c) => {
      const order = [...c.sectionOrder];
      const j = idx + dir;
      if (j < 0 || j >= order.length) return c;
      [order[idx], order[j]] = [order[j], order[idx]];
      return { ...c, sectionOrder: order };
    });
  }

  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 400 * 1024) {
      setErr("Logo terlalu besar (maks 400KB). Gunakan gambar lebih kecil.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setErr(null);
      setCfg((c) => ({ ...c, logoDataUrl: String(reader.result), showLogo: true }));
    };
    reader.onerror = () => setErr("Gagal membaca file logo.");
    reader.readAsDataURL(file);
  }

  async function save() {
    setErr(null);
    setNotice(null);
    setSaving(true);
    try {
      const repo = await getRepo();
      await repo.setReceiptConfig(cfg);
      setNotice("Desain struk tersimpan.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan desain struk");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="px-6 py-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      {/* Editor */}
      <div className="space-y-4">
        <Section title="Kertas & tata letak">
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label="Lebar kertas"
              value={String(cfg.paperWidth)}
              onChange={(v) => set("paperWidth", Number(v) === 48 ? 48 : 32)}
              options={[
                { value: "32", label: "58mm (32 kolom)" },
                { value: "48", label: "80mm (48 kolom)" },
              ]}
            />
            <SelectField
              label="Perataan header"
              value={cfg.headerAlign}
              onChange={(v) => set("headerAlign", v === "left" ? "left" : "center")}
              options={[
                { value: "center", label: "Tengah" },
                { value: "left", label: "Kiri" },
              ]}
            />
            <SelectField
              label="Baris item"
              value={cfg.itemLayout}
              onChange={(v) => set("itemLayout", v === "one-line" ? "one-line" : "two-line")}
              options={[
                { value: "two-line", label: "2 baris (nama + rincian)" },
                { value: "one-line", label: "1 baris (ringkas)" },
              ]}
            />
          </div>
        </Section>

        <Section title="Urutan bagian" desc="Susun posisi blok pada struk (naik/turun).">
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {cfg.sectionOrder.map((key, i) => (
              <li key={key} className="flex items-center justify-between gap-2 bg-card px-3 py-2">
                <span className="text-sm font-medium">
                  <span className="mr-2 text-ink-faint tabular-nums">{i + 1}.</span>
                  {SECTION_LABEL[key]}
                  {key === "logo" && !(cfg.showLogo && cfg.logoDataUrl) && (
                    <span className="ml-2 text-xs text-ink-faint">(logo nonaktif)</span>
                  )}
                </span>
                <span className="flex gap-1">
                  <OrderBtn
                    label={`Naikkan ${SECTION_LABEL[key]}`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </OrderBtn>
                  <OrderBtn
                    label={`Turunkan ${SECTION_LABEL[key]}`}
                    disabled={i === cfg.sectionOrder.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </OrderBtn>
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Header" desc="Nama toko diambil dari Pengaturan. Alamat/telepon bisa disembunyikan.">
          <div className="flex flex-wrap gap-4">
            <CheckRow checked={cfg.showAddress} onChange={(v) => set("showAddress", v)}>
              Tampilkan alamat
            </CheckRow>
            <CheckRow checked={cfg.showPhone} onChange={(v) => set("showPhone", v)}>
              Tampilkan telepon
            </CheckRow>
          </div>
          <TextAreaField
            label="Baris tambahan header"
            hint="Satu baris per enter, mis. tagline, NPWP, Instagram."
            value={cfg.headerExtra}
            onChange={(v) => set("headerExtra", v)}
            rows={3}
            placeholder={"@tokosaya\nNPWP 01.234.567.8-901.000"}
          />
        </Section>

        <Section
          title="Logo"
          desc="Dicetak sebagai raster hitam-putih di printer thermal. Gunakan gambar kontras tinggi (maks 400KB)."
        >
          <div className="flex flex-wrap items-center gap-4">
            <CheckRow checked={cfg.showLogo} onChange={(v) => set("showLogo", v)}>
              Tampilkan logo
            </CheckRow>
            <label className="cursor-pointer rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition hover:bg-subtle focus-within:ring-2 focus-within:ring-brand-500/40">
              {cfg.logoDataUrl ? "Ganti gambar…" : "Unggah gambar…"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={onLogoFile}
                className="sr-only"
              />
            </label>
            {cfg.logoDataUrl && (
              <>
                <img
                  src={cfg.logoDataUrl}
                  alt="Pratinjau logo"
                  className="h-10 w-auto rounded border border-line bg-white object-contain"
                />
                <button
                  type="button"
                  onClick={() => set("logoDataUrl", null)}
                  className="text-sm font-medium text-red-600 transition hover:underline dark:text-red-400"
                >
                  Hapus logo
                </button>
              </>
            )}
          </div>
        </Section>

        <Section title="Kolom yang ditampilkan">
          <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            <CheckRow checked={cfg.show.number} onChange={(v) => setShow("number", v)}>
              Nomor transaksi
            </CheckRow>
            <CheckRow checked={cfg.show.dateTime} onChange={(v) => setShow("dateTime", v)}>
              Tanggal &amp; waktu
            </CheckRow>
            <CheckRow checked={cfg.show.cashier} onChange={(v) => setShow("cashier", v)}>
              Kasir
            </CheckRow>
            <CheckRow checked={cfg.show.itemDetail} onChange={(v) => setShow("itemDetail", v)}>
              Rincian qty × harga
            </CheckRow>
            <CheckRow checked={cfg.show.subtotal} onChange={(v) => setShow("subtotal", v)}>
              Subtotal
            </CheckRow>
            <CheckRow checked={cfg.show.discount} onChange={(v) => setShow("discount", v)}>
              Diskon (bila ada)
            </CheckRow>
            <CheckRow checked={cfg.show.tax} onChange={(v) => setShow("tax", v)}>
              Pajak (bila ada)
            </CheckRow>
            <CheckRow checked={cfg.show.payments} onChange={(v) => setShow("payments", v)}>
              Rincian pembayaran
            </CheckRow>
            <CheckRow checked={cfg.show.change} onChange={(v) => setShow("change", v)}>
              Kembalian
            </CheckRow>
          </div>
        </Section>

        <Section title="Label teks" desc="Ubah kata pada struk sesuai kebutuhan toko.">
          <div className="grid gap-3 sm:grid-cols-2">
            <LabelField label="Nomor" value={cfg.labels.number} onChange={(v) => setLabel("number", v)} />
            <LabelField label="Waktu" value={cfg.labels.dateTime} onChange={(v) => setLabel("dateTime", v)} />
            <LabelField label="Kasir" value={cfg.labels.cashier} onChange={(v) => setLabel("cashier", v)} />
            <LabelField label="Subtotal" value={cfg.labels.subtotal} onChange={(v) => setLabel("subtotal", v)} />
            <LabelField label="Diskon" value={cfg.labels.discount} onChange={(v) => setLabel("discount", v)} />
            <LabelField label="Pajak" value={cfg.labels.tax} onChange={(v) => setLabel("tax", v)} />
            <LabelField label="Total" value={cfg.labels.total} onChange={(v) => setLabel("total", v)} />
            <LabelField label="Kembalian" value={cfg.labels.change} onChange={(v) => setLabel("change", v)} />
          </div>
        </Section>

        <Section title="Footer" desc="Ucapan/catatan di kaki struk.">
          <TextAreaField
            label="Teks footer"
            hint="Satu baris per enter, mis. ucapan terima kasih, kebijakan retur."
            value={cfg.footerText}
            onChange={(v) => set("footerText", v)}
            rows={3}
            placeholder={"Terima kasih telah berbelanja\nBarang yang dibeli tidak dapat ditukar"}
          />
        </Section>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? "Menyimpan…" : "Simpan Desain"}
          </button>
          <button
            type="button"
            onClick={() => {
              setCfg(DEFAULT_RECEIPT_CONFIG);
              setNotice(null);
              setErr(null);
            }}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
          >
            Kembalikan ke default
          </button>
          {notice && (
            <span role="status" className="text-sm font-medium text-emerald-600 dark:text-emerald-400">
              {notice}
            </span>
          )}
          {err && (
            <span role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
              {err}
            </span>
          )}
        </div>
      </div>

      {/* Pratinjau: panel kanan terisi penuh, kertas sticky mengikuti scroll */}
      <aside aria-label="Pratinjau struk" className="rounded-2xl border border-line bg-subtle">
        <div className="p-4 lg:sticky lg:top-6">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Pratinjau</h2>
            <span className="rounded-full bg-card px-2 py-0.5 text-xs font-medium text-ink-muted tabular-nums">
              {cfg.paperWidth === 48 ? "80mm · 48 kolom" : "58mm · 32 kolom"}
            </span>
          </div>
          <div className="overflow-x-auto pb-1">
            <PreviewPaper rows={rows} cfg={cfg} />
          </div>
          <p className="mt-3 text-center text-xs text-ink-faint">Data hanya contoh</p>
        </div>
      </aside>
      </div>
    </div>
  );
}

// ---- Bagian & kontrol ----

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <div className="mb-3">
        <h2 className="text-base font-bold">{title}</h2>
        {desc && <p className="mt-0.5 text-xs text-ink-muted">{desc}</p>}
      </div>
      {children}
    </section>
  );
}

function CheckRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
          checked ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card"
        }`}
      >
        {checked && <CheckIcon />}
      </span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-ink-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function LabelField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-ink-muted">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={24}
        className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
      />
    </label>
  );
}

function TextAreaField({
  label,
  hint,
  value,
  onChange,
  rows = 3,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="mt-3 block text-sm">
      <span className="mb-1.5 block font-medium text-ink-muted">{label}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className="w-full resize-y rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
      />
      {hint && <span className="mt-1 block text-xs text-ink-faint">{hint}</span>}
    </label>
  );
}

function OrderBtn({
  children,
  label,
  onClick,
  disabled,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted transition hover:bg-subtle hover:text-ink disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Pratinjau "kertas" struk: blok teks monospace + logo gambar, sesuai urutan. */
function PreviewPaper({ rows, cfg }: { rows: ReceiptRow[]; cfg: ReceiptConfig }) {
  const nodes: ReactNode[] = [];
  let buf: string[] = [];
  const flush = (k: string) => {
    if (!buf.length) return;
    nodes.push(
      <pre key={`t-${k}`} className="whitespace-pre font-mono text-[11px] leading-[1.5] text-black">
        {buf.join("\n")}
      </pre>,
    );
    buf = [];
  };
  rows.forEach((r, i) => {
    if (typeof r === "string") {
      buf.push(r);
    } else {
      flush(`b${i}`);
      if (cfg.logoDataUrl) {
        nodes.push(
          <img
            key={`logo-${i}`}
            src={cfg.logoDataUrl}
            alt="Logo"
            className="mx-auto my-1 max-h-24 w-auto object-contain"
            style={{ maxWidth: `${cfg.paperWidth}ch` }}
          />,
        );
      }
    }
  });
  flush("end");
  return (
    <div className="mx-auto w-max rounded-[3px] bg-white px-4 py-5 text-black shadow-[0_2px_14px_rgba(15,23,42,0.12)]">
      {nodes}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
