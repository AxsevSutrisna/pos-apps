import { useState } from "react";
import { getRepo, isTauri } from "@/data/repo";
import { printReceipt, printReceiptSystem } from "@/services/printing";
import { backupDatabase, restoreDatabase } from "@/services/backup";
import { formatReceiptText } from "@/domain/receipt";
import type {
  PrinterConfig,
  PrintMethod,
  PrintPrefs,
  ShiftPrefs,
  StoreInfo,
  TaxPrefs,
} from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { Field, Input, ErrorState } from "@/components";

export function PengaturanPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const repo = await getRepo();
    const [store, printer, printPrefs, taxPrefs, shiftPrefs] = await Promise.all([
      repo.getStore(),
      repo.getPrinterConfig(),
      repo.getPrintPrefs(),
      repo.getTaxPrefs(),
      repo.getShiftPrefs(),
    ]);
    return { store, printer, printPrefs, taxPrefs, shiftPrefs };
  });

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pengaturan</h1>
        <p className="text-sm text-ink-muted">Info toko &amp; pencetakan struk</p>
      </header>

      <div className="space-y-5 px-6 py-5">
        {loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : loading || !data ? (
          <p className="py-10 text-center text-ink-faint">Memuat…</p>
        ) : (
          <SettingsForm
            initialStore={data.store}
            initialPrinter={data.printer}
            initialPrefs={data.printPrefs}
            initialTaxPrefs={data.taxPrefs}
            initialShiftPrefs={data.shiftPrefs}
          />
        )}
        <BackupCard />
      </div>
    </div>
  );
}

function SettingsForm({
  initialStore,
  initialPrinter,
  initialPrefs,
  initialTaxPrefs,
  initialShiftPrefs,
}: {
  initialStore: StoreInfo;
  initialPrinter: PrinterConfig | null;
  initialPrefs: PrintPrefs;
  initialTaxPrefs: TaxPrefs;
  initialShiftPrefs: ShiftPrefs;
}) {
  const [store, setStore] = useState<StoreInfo>(initialStore);
  const [printer, setPrinter] = useState<PrinterConfig>(
    initialPrinter ?? { host: "", port: 9100, type: "EPSON", openDrawer: true },
  );
  const [method, setMethod] = useState<PrintMethod>(initialPrefs.method);
  const [autoPrint, setAutoPrint] = useState(initialPrefs.autoPrint);
  const [copies, setCopies] = useState(initialPrefs.copies);
  const [taxEnabled, setTaxEnabled] = useState(initialTaxPrefs.enabled);
  const [taxRatePct, setTaxRatePct] = useState(String(initialTaxPrefs.defaultRatePct));
  const [taxLabel, setTaxLabel] = useState(initialTaxPrefs.label);
  const [requireOpenShift, setRequireOpenShift] = useState(initialShiftPrefs.requireOpenShift);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!store.name.trim()) {
      setError("Nama toko wajib diisi");
      return;
    }
    if (method === "thermal" && !printer.host.trim()) {
      setError("IP/host printer wajib diisi untuk metode Thermal");
      return;
    }
    setSaving(true);
    try {
      const repo = await getRepo();
      await Promise.all([
        repo.setStore(store),
        repo.setPrinterConfig(printer.host.trim() ? printer : null),
        repo.setPrintPrefs({ method, autoPrint, copies }),
        repo.setTaxPrefs({
          enabled: taxEnabled,
          defaultRatePct: Number(taxRatePct) || 0,
          label: taxLabel.trim() || "PPN",
        }),
        repo.setShiftPrefs({ requireOpenShift }),
      ]);
      setNotice("Pengaturan tersimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan pengaturan");
    } finally {
      setSaving(false);
    }
  }

  async function testPrint() {
    setNotice(null);
    setError(null);
    if (method === "none") {
      setNotice("Metode 'Tanpa cetak' aktif. Struk hanya tampil di layar.");
      return;
    }
    if (method === "thermal" && !printer.host.trim()) {
      setError("Isi IP/host printer dulu.");
      return;
    }
    const sample = {
      store,
      number: "TEST-0001",
      at: new Date(),
      cashier: "Uji",
      items: [{ name: "Uji Cetak", qty: 1, price: 0, lineTotal: 0 }],
      subtotal: 0,
      discount: 0,
      tax: 0,
      total: 0,
      payments: [],
      paid: 0,
      change: 0,
      footer: "Struk uji. Printer OK",
    };
    try {
      const cfg = await (await getRepo()).getReceiptConfig();
      if (method === "system") {
        printReceiptSystem(formatReceiptText(sample, cfg));
        setNotice("Dialog cetak dibuka.");
      } else {
        await printReceipt(sample, printer, cfg, copies);
        setNotice("Struk uji terkirim ke printer.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal uji cetak.");
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      {/* Info toko */}
      <Card title="Info Toko" desc="Tampil di kepala struk.">
        <Field label="Nama toko *">
          <Input value={store.name} onChange={(v) => setStore({ ...store, name: v })} />
        </Field>
        <Field label="Alamat">
          <Input
            value={store.address ?? ""}
            onChange={(v) => setStore({ ...store, address: v })}
          />
        </Field>
        <Field label="Telepon">
          <Input
            value={store.phone ?? ""}
            onChange={(v) => setStore({ ...store, phone: v })}
          />
        </Field>
      </Card>

      {/* Pencetakan struk */}
      <Card title="Pencetakan Struk" desc="Pilih cara mencetak struk saat transaksi selesai.">
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-ink-muted">Metode cetak</span>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as PrintMethod)}
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
          >
            <option value="thermal">Thermal (jaringan ESC/POS)</option>
            <option value="system">Printer sistem (dialog Windows / PDF)</option>
            <option value="none">Tanpa cetak (struk digital)</option>
          </select>
        </label>

        {method !== "none" && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoPrint}
              onChange={(e) => setAutoPrint(e.target.checked)}
              className="h-4 w-4 accent-brand-600"
            />
            Cetak otomatis setelah transaksi
          </label>
        )}
        {method !== "none" && !autoPrint && (
          <p className="text-xs text-ink-faint">
            Struk dicetak lewat tombol "Cetak Struk" di layar sukses transaksi.
          </p>
        )}

        {method === "thermal" && (
          <div className="space-y-3 rounded-xl border border-line bg-subtle p-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Field label="IP / Host *">
                  <Input
                    value={printer.host}
                    onChange={(v) => setPrinter({ ...printer, host: v })}
                    placeholder="192.168.1.50"
                    inputMode="numeric"
                  />
                </Field>
              </div>
              <Field label="Port">
                <Input
                  value={String(printer.port)}
                  onChange={(v) => setPrinter({ ...printer, port: Number(v) || 9100 })}
                  inputMode="numeric"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tipe">
                <select
                  value={printer.type}
                  onChange={(e) =>
                    setPrinter({ ...printer, type: e.target.value as PrinterConfig["type"] })
                  }
                  className="w-full rounded-lg border border-line bg-card px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                >
                  <option value="EPSON">EPSON</option>
                  <option value="STAR">STAR</option>
                </select>
              </Field>
              <Field label="Salinan">
                <select
                  value={String(copies)}
                  onChange={(e) => setCopies(Number(e.target.value))}
                  className="w-full rounded-lg border border-line bg-card px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                >
                  <option value="1">1 lembar</option>
                  <option value="2">2 lembar</option>
                  <option value="3">3 lembar</option>
                </select>
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={printer.openDrawer}
                onChange={(e) => setPrinter({ ...printer, openDrawer: e.target.checked })}
                className="h-4 w-4 accent-brand-600"
              />
              Buka laci kas setelah cetak
            </label>
          </div>
        )}
        {method === "system" && (
          <p className="rounded-xl border border-line bg-subtle p-3 text-xs text-ink-muted">
            Struk dicetak lewat dialog printer Windows. Anda bisa memilih printer biasa
            (A4/struk) atau "Microsoft Print to PDF" untuk menyimpan sebagai berkas PDF.
          </p>
        )}
        {method === "none" && (
          <p className="rounded-xl border border-line bg-subtle p-3 text-xs text-ink-muted">
            Struk tidak dicetak; hanya ditampilkan di layar setelah transaksi selesai.
          </p>
        )}

        {method !== "none" && (
          <button
            type="button"
            onClick={testPrint}
            className="rounded-lg border border-line px-4 py-2 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
          >
            Uji cetak
          </button>
        )}
      </Card>

      {/* Pajak / PPN */}
      <Card title="Pajak / PPN" desc="Tarif pajak default saat menambah produk baru.">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={taxEnabled}
            onChange={(e) => setTaxEnabled(e.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          Aktifkan pajak default pada produk baru
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tarif default (%)">
            <Input
              value={taxRatePct}
              onChange={(v) => setTaxRatePct(v.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              placeholder="11"
            />
          </Field>
          <Field label="Label pajak">
            <Input value={taxLabel} onChange={setTaxLabel} placeholder="PPN" />
          </Field>
        </div>
        <p className="text-xs text-ink-faint">
          Pajak dihitung eksklusif di atas harga jual per item sesuai tarif masing-masing varian.
        </p>
      </Card>

      {/* Shift kasir */}
      <Card title="Operasional Kasir" desc="Kontrol sesi kas sebelum melakukan penjualan.">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={requireOpenShift}
            onChange={(e) => setRequireOpenShift(e.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          Wajib buka shift sebelum transaksi di Kasir
        </label>
        <p className="text-xs text-ink-faint">
          Bila aktif, kasir harus membuka sesi kas di menu Shift / Kas sebelum dapat menekan Bayar.
        </p>
      </Card>
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
          {notice}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-xl bg-brand-600 py-3 font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50 sm:w-auto sm:px-12"
      >
        {saving ? "Menyimpan…" : "Simpan Pengaturan"}
      </button>
    </form>
  );
}

function BackupCard() {
  const desktop = isTauri();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  async function doBackup() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const path = await backupDatabase();
      setNotice(path ? `Cadangan tersimpan: ${path}` : "Dibatalkan.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat cadangan");
    } finally {
      setBusy(false);
    }
  }

  async function doRestore() {
    setConfirmRestore(false);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const ok = await restoreDatabase();
      if (ok) {
        setNotice("Data dipulihkan. Memuat ulang aplikasi…");
        setTimeout(() => location.reload(), 1200);
      } else {
        setNotice("Dibatalkan.");
        setBusy(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memulihkan data");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-6 shadow-card">
      <h2 className="text-base font-bold">Cadangan Data</h2>
      <p className="mb-4 text-sm text-ink-muted">
        Simpan seluruh data (produk, stok, transaksi, pengaturan) ke satu berkas, atau pulihkan
        dari cadangan. Rutin lakukan cadangan — data tersimpan hanya di komputer ini.
      </p>
      {!desktop && (
        <p className="mb-3 rounded-lg bg-subtle px-3 py-2 text-xs text-ink-muted">
          Fitur ini hanya berjalan di aplikasi desktop.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={doBackup}
          disabled={busy || !desktop}
          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
        >
          Buat cadangan
        </button>
        <button
          type="button"
          onClick={() => setConfirmRestore(true)}
          disabled={busy || !desktop}
          className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink transition hover:bg-subtle disabled:opacity-50"
        >
          Pulihkan dari cadangan
        </button>
      </div>

      {confirmRestore && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            Memulihkan akan MENGGANTI seluruh data saat ini dengan isi berkas cadangan. Lanjutkan?
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={doRestore}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
            >
              Ya, pulihkan
            </button>
            <button
              type="button"
              onClick={() => setConfirmRestore(false)}
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-subtle"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 break-all rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-3 break-all rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
          {notice}
        </p>
      )}
    </section>
  );
}

function Card({
  title,
  desc,
  children,
}: {
  title: string;
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-6 shadow-card">
      <h2 className="text-base font-bold">{title}</h2>
      <p className="mb-4 text-sm text-ink-muted">{desc}</p>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

