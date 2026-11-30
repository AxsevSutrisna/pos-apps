import { useState, type ComponentType } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";

const COLLAPSE_KEY = "pos.sidebar.collapsed";

type NavItem = {
  to: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  permission?: string;
  end?: boolean;
};

const NAV: NavItem[] = [
  { to: "/", label: "Beranda", Icon: HomeIcon, end: true },
  { to: "/kasir", label: "Kasir / POS", Icon: CartIcon, permission: "pos.use" },
  { to: "/produk", label: "Produk & Stok", Icon: BoxIcon, permission: "produk.view" },
  { to: "/stok", label: "Stok & Mutasi", Icon: LayersIcon, permission: "produk.view" },
  { to: "/opname", label: "Stok Opname", Icon: ClipboardIcon, permission: "produk.manage" },
  { to: "/transfer", label: "Transfer Gudang", Icon: SwapIcon, permission: "produk.manage" },
  { to: "/pembelian", label: "Pembelian", Icon: TruckIcon, permission: "pembelian.manage" },
  { to: "/laporan", label: "Laporan", Icon: ChartIcon, permission: "laporan.view" },
  { to: "/pengaturan", label: "Pengaturan", Icon: GearIcon, permission: "pengaturan.manage" },
  { to: "/pengguna", label: "Pengguna", Icon: UsersIcon, permission: "users.manage" },
  { to: "/peran", label: "Peran & Hak Akses", Icon: ShieldIcon, permission: "roles.manage" },
];

export function AppLayout() {
  const { user, can, logout } = useAuth();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* abaikan */
      }
      return next;
    });
  }

  const items = NAV.filter((n) => !n.permission || can(n.permission));

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex h-screen overflow-hidden bg-app text-ink">
      {/* Backdrop (mobile) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={[
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-panel transition-[width,transform] duration-200 md:static md:translate-x-0",
          collapsed ? "w-[72px]" : "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        ].join(" ")}
      >
        {/* Atas: tombol ciutkan (☰) + brand */}
        <div
          className={`flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 ${
            collapsed ? "justify-center" : ""
          }`}
        >
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Lebarkan menu" : "Ciutkan menu"}
            title={collapsed ? "Lebarkan menu" : "Ciutkan menu"}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-subtle hover:text-ink md:flex"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
                <BagIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-bold">POS Kasir</p>
                <p className="truncate font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  v1 · desktop
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? n.label : undefined}
              className={({ isActive }) =>
                [
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition",
                  collapsed ? "justify-center" : "",
                  isActive
                    ? "bg-subtle font-semibold text-ink"
                    : "text-ink-muted hover:bg-subtle hover:text-ink",
                ].join(" ")
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-brand-600" />
                  )}
                  <n.Icon className="h-5 w-5 shrink-0" />
                  {!collapsed && <span className="truncate">{n.label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* User + logout */}
        <div className="border-t border-line p-3">
          <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
              {user?.name.charAt(0).toUpperCase() ?? "?"}
            </span>
            {!collapsed && user && (
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-semibold">{user.name}</p>
                <p className="truncate text-xs text-ink-faint">{user.roleName}</p>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              title="Keluar"
              aria-label="Keluar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-red-50 hover:text-red-600"
            >
              <LogoutIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Konten */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar hanya di layar kecil (untuk tombol menu) */}
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Buka menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition hover:bg-subtle hover:text-ink"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <span className="font-bold">POS Kasir</span>
        </div>

        <main className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

// ---- Ikon ----

function IconBase({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9 21v-6h6v6" />
    </IconBase>
  );
}
function CartIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </IconBase>
  );
}
function BoxIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </IconBase>
  );
}
function LayersIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="m12 2 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </IconBase>
  );
}
function SwapIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M7 4 3 8l4 4" />
      <path d="M3 8h14" />
      <path d="m17 20 4-4-4-4" />
      <path d="M21 16H7" />
    </IconBase>
  );
}
function ClipboardIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1Z" />
      <path d="M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2" />
      <path d="m9 13 2 2 4-4" />
    </IconBase>
  );
}
function TruckIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M1 3h13v13H1z" />
      <path d="M14 8h4l3 3v5h-7" />
      <circle cx="6" cy="18" r="1.6" />
      <circle cx="18" cy="18" r="1.6" />
    </IconBase>
  );
}
function ChartIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 3v18h18" />
      <path d="M7 15l3-4 3 3 4-6" />
    </IconBase>
  );
}
function GearIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </IconBase>
  );
}
function UsersIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </IconBase>
  );
}
function ShieldIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </IconBase>
  );
}
function MenuIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 12h18M3 6h18M3 18h18" />
    </IconBase>
  );
}
function LogoutIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </IconBase>
  );
}
function BagIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </IconBase>
  );
}
