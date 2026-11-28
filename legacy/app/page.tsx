import Link from "next/link";

type Tile = {
  href: string;
  title: string;
  desc: string;
  ready: boolean;
};

const TILES: Tile[] = [
  { href: "/kasir", title: "Kasir / POS", desc: "Scan, keranjang, bayar & cetak struk", ready: true },
  { href: "/produk", title: "Produk & Stok", desc: "Katalog, harga, stok real-time, opname", ready: true },
  { href: "/laporan", title: "Laporan", desc: "Penjualan harian, laba, produk terlaris", ready: false },
  { href: "/pengaturan", title: "Pengaturan", desc: "Info toko, printer thermal, pengguna", ready: false },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <p className="font-mono text-xs uppercase tracking-widest text-teal-700 dark:text-teal-400">
          POS v1 · lokal
        </p>
        <h1 className="mt-1 text-3xl font-bold">Toko Serba Ada</h1>
        <p className="mt-2 text-slate-500">Pilih modul untuk mulai bekerja.</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {TILES.map((t) =>
            t.ready ? (
              <Link
                key={t.href}
                href={t.href}
                className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-600 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">{t.title}</h2>
                  <span className="text-teal-700 transition group-hover:translate-x-0.5 dark:text-teal-400">
                    →
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-500">{t.desc}</p>
              </Link>
            ) : (
              <div
                key={t.href}
                className="rounded-2xl border border-dashed border-slate-300 bg-white/50 p-5 opacity-60 dark:border-slate-700 dark:bg-slate-900/50"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">{t.title}</h2>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800">
                    segera
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-500">{t.desc}</p>
              </div>
            ),
          )}
        </div>
      </div>
    </main>
  );
}
