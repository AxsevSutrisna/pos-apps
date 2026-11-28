import { Link, useNavigate } from "react-router-dom";
import type { Role } from "@/db/types";
import { useAuth } from "@/auth/AuthContext";

type Tile = {
  href: string;
  title: string;
  desc: string;
  roles?: Role[]; // kosong = semua peran
};

const TILES: Tile[] = [
  { href: "/kasir", title: "Kasir / POS", desc: "Scan, keranjang, bayar & cetak struk" },
  { href: "/produk", title: "Produk & Stok", desc: "Katalog, harga, stok real-time, opname", roles: ["OWNER", "ADMIN"] },
  { href: "/laporan", title: "Laporan", desc: "Penjualan harian, laba, produk terlaris", roles: ["OWNER", "ADMIN"] },
  { href: "/pengaturan", title: "Pengaturan", desc: "Info toko, printer thermal, pengguna", roles: ["OWNER"] },
];

const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Pemilik",
  ADMIN: "Admin",
  CASHIER: "Kasir",
};

export function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const tiles = TILES.filter((t) => !t.roles || (user && t.roles.includes(user.role)));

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
                Masuk sebagai <b className="text-slate-700 dark:text-slate-200">{user.name}</b>{" "}
                · {ROLE_LABEL[user.role]}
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
