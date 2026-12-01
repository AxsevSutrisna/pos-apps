import { useState } from "react";
import { getRepo } from "@/data/repo";
import { printReceipt, printReceiptSystem } from "@/services/printing";
import { formatReceiptText } from "@/domain/receipt";
import type { PrinterConfig, PrintMethod, PrintPrefs, StoreInfo } from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { Field, Input, ErrorState } from "@/components";

export function PengaturanPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const repo = await getRepo();
    const [store, printer, printPrefs] = await Promise.all([
      repo.getStore(),
      repo.getPrinterConfig(),
      repo.getPrintPrefs(),
    ]);
    return { store, printer, printPrefs };
  });

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pengaturan</h1>
        <p className="text-sm text-ink-muted">Info toko &amp; pencetakan struk</p>
      </header>

      <div className="px-6 py-5">
        {loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : loading || !data ? (
          <p className="py-10 text-center text-ink-faint">Memuat…</p>
        ) : (
          <SettingsForm
            initialStore={data.store}
            initialPrinter={data.printer}
            initialPrefs={data.printPrefs}
          />
        )}
      </div>
    </div>
  );
}

function SettingsForm({
  initialStore,
  initialPrinter,
  initialPrefs,
}: {
  initialStore: StoreInfo;
  initialPrinter: PrinterConfig | null;
  initialPrefs: PrintPrefs;
}) {
  const [store, setStore] = useState<StoreInfo>(initialStore);
  const [printer, setPrinter] = useState<PrinterConfig>(
    initialPrinter ?? { host: "", port: 9100, type: "EPSON", openDrawer: true },
  );
  const [method, setMethod] = useState<PrintMethod>(initialPrefs.method);
  const [autoPrint, setAutoPrint] = useState(initialPrefs.autoPrint);
  const [copies, setCopies] = useState(initialPrefs.copies);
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
      await repo.setStore(store);
      await repo.setPrinterConfig(printer.host.trim() ? printer : null);
      await repo.setPrintPrefs({ method, autoPrint, copies });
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

