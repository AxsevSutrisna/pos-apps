import { useState } from "react";
import { Link } from "react-router-dom";
import { getRepo } from "@/db/repo";
import { printReceipt } from "@/lib/print";
import type { PrinterConfig, StoreInfo } from "@/db/types";
import { useAsyncData } from "@/lib/useAsyncData";

export function PengaturanPage() {
  const { data, loading } = useAsyncData(async () => {
    const repo = await getRepo();
    const [store, printer] = await Promise.all([
      repo.getStore(),
      repo.getPrinterConfig(),
    ]);
    return { store, printer };
  });

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
            ← Beranda
          </Link>
          <h1 className="text-lg font-bold">Pengaturan</h1>
        </div>
      </header>

      <div className="mx-auto max-w-2xl p-4">
        {loading || !data ? (
          <p className="py-10 text-center text-slate-400">Memuat…</p>
        ) : (
          <SettingsForm initialStore={data.store} initialPrinter={data.printer} />
        )}
      </div>
    </main>
  );
}

function SettingsForm({
  initialStore,
  initialPrinter,
}: {
  initialStore: StoreInfo;
  initialPrinter: PrinterConfig | null;
}) {
  const [store, setStore] = useState<StoreInfo>(initialStore);
  const [printerOn, setPrinterOn] = useState(!!initialPrinter);
  const [printer, setPrinter] = useState<PrinterConfig>(
    initialPrinter ?? { host: "", port: 9100, type: "EPSON", openDrawer: true },
  );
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
    if (printerOn && !printer.host.trim()) {
      setError("IP/host printer wajib diisi saat printer diaktifkan");
      return;
    }
    setSaving(true);
    try {
      const repo = await getRepo();
      await repo.setStore(store);
      await repo.setPrinterConfig(printerOn ? printer : null);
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
    if (!printer.host.trim()) {
      setError("Isi IP/host printer dulu.");
      return;
    }
    try {
      await printReceipt(
        {
          store,
          number: "TEST-0001",
          at: new Date(),
          items: [{ name: "Uji Cetak", qty: 1, price: 0, lineTotal: 0 }],
          subtotal: 0,
          discount: 0,
          tax: 0,
          total: 0,
          payments: [],
          paid: 0,
          change: 0,
          footer: "Struk uji — printer OK",
        },
        printer,
      );
      setNotice("Struk uji terkirim ke printer.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal uji cetak.");
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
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

      {/* Printer thermal */}
      <Card
        title="Printer Thermal"
        desc="Printer jaringan ESC/POS (TCP). Aktif di aplikasi desktop."
      >
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={printerOn}
            onChange={(e) => setPrinterOn(e.target.checked)}
            className="h-4 w-4 accent-teal-700"
          />
          Aktifkan printer
        </label>

        {printerOn && (
          <div className="mt-3 space-y-3">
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="EPSON">EPSON</option>
                  <option value="STAR">STAR</option>
                </select>
              </Field>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <input
                  type="checkbox"
                  checked={printer.openDrawer}
                  onChange={(e) => setPrinter({ ...printer, openDrawer: e.target.checked })}
                  className="h-4 w-4 accent-teal-700"
                />
                Buka laci kas setelah cetak
              </label>
            </div>
            <button
              type="button"
              onClick={testPrint}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:border-teal-600 hover:text-teal-700 dark:border-slate-700 dark:hover:text-teal-400"
            >
              Uji cetak
            </button>
          </div>
        )}
      </Card>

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
        className="w-full rounded-xl bg-teal-700 py-3 font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-base font-bold">{title}</h2>
      <p className="mb-4 text-sm text-slate-500">{desc}</p>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Input({
  value,
  onChange,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
      {...rest}
    />
  );
}
