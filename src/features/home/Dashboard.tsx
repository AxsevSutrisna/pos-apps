import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/app/auth";

type Tile = {
  href: string;
  title: string;
  desc: string;
  permission?: string; // kosong = semua pengguna terautentikasi
};

const TILES: Tile[] = [
  { href: "/kasir", title: "Kasir / POS", desc: "Scan, keranjang, bayar & cetak struk", permission: "pos.use" },
  { href: "/produk", title: "Produk & Stok", desc: "Katalog, harga, stok real-time, opname", permission: "produk.view" },
  { href: "/laporan", title: "Laporan", desc: "Penjualan harian, laba, produk terlaris", permission: "laporan.view" },
  { href: "/pengaturan", title: "Pengaturan", desc: "Info toko & printer thermal", permission: "pengaturan.manage" },
  { href: "/pengguna", title: "Pengguna", desc: "Kelola akun & peran pengguna", permission: "users.manage" },
  { href: "/peran", title: "Peran & Hak Akses", desc: "Atur permission tiap peran", permission: "roles.manage" },
];

export function Dashboard() {
  const { user, can, logout } = useAuth();
  const navigate = useNavigate();

  const tiles = TILES.filter((t) => !t.permission || can(t.permission));

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-teal-700 dark:text-teal-400">
              POS v1 · desktop
            </p>
            <h1 className="mt-1 text-3xl font-bold">Toko Serba Ada</h1>
            {user && (
              <p className="mt-2 text-sm text-slate-500">
                Masuk sebagai{" "}
                <b className="text-slate-700 dark:text-slate-200">{user.name}</b> ·{" "}
                {user.roleName}
              </p>
            )}
          </div>
          <button
            onClick={() => {
              logout();
              navigate("/login", { replace: true });
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:border-red-400 hover:text-red-600 dark:border-slate-700"
          >
            Keluar
          </button>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {tiles.map((t) => (
            <Link
              key={t.href}
              to={t.href}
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
          ))}
        </div>
      </div>
    </main>
  );
}
