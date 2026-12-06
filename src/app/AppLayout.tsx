import { useEffect, useState, type ComponentType } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";

const COLLAPSE_KEY = "pos.sidebar.collapsed";
const GROUPS_KEY = "pos.sidebar.groups";

type IconCmp = ComponentType<{ className?: string }>;

type NavLeafItem = {
  to: string;
  label: string;
  Icon: IconCmp;
  permission?: string;
  end?: boolean;
};
type NavGroup = {
  id: string;
  label: string;
  Icon: IconCmp;
  children: NavLeafItem[];
};
/** Node navigasi: item langsung, atau grup yang bisa dibuka/tutup. */
type NavNode = ({ kind: "item" } & NavLeafItem) | ({ kind: "group" } & NavGroup);

const NAV: NavNode[] = [
  { kind: "item", to: "/", label: "Beranda", Icon: HomeIcon, end: true },
  { kind: "item", to: "/kasir", label: "Kasir / POS", Icon: CartIcon, permission: "pos.use" },
  { kind: "item", to: "/riwayat", label: "Riwayat Transaksi", Icon: HistoryIcon, permission: "pos.use" },
  { kind: "item", to: "/shift", label: "Shift / Kas", Icon: DrawerIcon, permission: "pos.use" },
  {
    kind: "group",
    id: "inventori",
    label: "Inventori",
    Icon: WarehouseIcon,
    children: [
      { to: "/produk", label: "Produk & Stok", Icon: BoxIcon, permission: "produk.view" },
      { to: "/stok", label: "Stok & Mutasi", Icon: LayersIcon, permission: "produk.view" },
      { to: "/reorder", label: "Perlu Dipesan", Icon: AlertIcon, permission: "produk.view" },
      { to: "/stok-mati", label: "Stok Mati", Icon: TrendingDownIcon, permission: "produk.view" },
      { to: "/opname", label: "Stok Opname", Icon: ClipboardIcon, permission: "produk.manage" },
      { to: "/transfer", label: "Transfer Gudang", Icon: SwapIcon, permission: "produk.manage" },
      { to: "/susut", label: "Penyesuaian & Susut", Icon: TrendingDownIcon, permission: "produk.manage" },
      { to: "/kadaluwarsa", label: "Kedaluwarsa", Icon: CalendarIcon, permission: "produk.view" },
      { to: "/pembelian", label: "Pembelian", Icon: TruckIcon, permission: "pembelian.manage" },
    ],
  },
  {
    kind: "group",
    id: "keuangan",
    label: "Keuangan",
    Icon: WalletIcon,
    children: [
      { to: "/pelanggan", label: "Pelanggan", Icon: UserIcon, permission: "pos.use" },
      { to: "/hutang", label: "Hutang Supplier", Icon: TruckIcon, permission: "pembelian.manage" },
      { to: "/konsinyasi", label: "Konsinyasi", Icon: BoxIcon, permission: "pembelian.manage" },
      { to: "/promo", label: "Promo & Voucher", Icon: TagIcon, permission: "pengaturan.manage" },
      { to: "/pengeluaran", label: "Pengeluaran", Icon: WalletIcon, permission: "laporan.view" },
    ],
  },
  { kind: "item", to: "/laporan", label: "Laporan", Icon: ChartIcon, permission: "laporan.view" },
  {
    kind: "group",
    id: "administrasi",
    label: "Administrasi",
    Icon: SlidersIcon,
    children: [
      { to: "/pengaturan", label: "Pengaturan", Icon: GearIcon, permission: "pengaturan.manage" },
      { to: "/struk", label: "Desain Struk", Icon: ReceiptIcon, permission: "pengaturan.manage" },
      { to: "/pengguna", label: "Pengguna", Icon: UsersIcon, permission: "users.manage" },
      { to: "/peran", label: "Peran & Hak Akses", Icon: ShieldIcon, permission: "roles.manage" },
      { to: "/audit", label: "Jejak Audit", Icon: HistoryIcon, permission: "users.manage" },
    ],
  },
];

/** Baris link daun (dipakai di mode penuh & icon-rail). */
function NavLeaf({
  item,
  collapsed = false,
  indent = false,
  onNavigate,
}: {
  item: NavLeafItem;
  collapsed?: boolean;
  indent?: boolean;
  onNavigate: () => void;
}) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        [
          "group relative flex min-h-[44px] items-center gap-3 rounded-lg text-sm transition",
          collapsed ? "justify-center px-3 py-2.5" : indent ? "px-3 py-2" : "px-3 py-2.5",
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
          <item.Icon className={indent ? "h-[18px] w-[18px] shrink-0" : "h-5 w-5 shrink-0"} />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </>
      )}
    </NavLink>
  );
}

export function AppLayout() {
  const { user, can, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(GROUPS_KEY) || "{}");
      // Jaga invarian eksklusif: paling banyak satu grup terbuka.
      const firstOpen = Object.keys(raw).find((k) => raw[k]);
      return firstOpen ? { [firstOpen]: true } : {};
    } catch {
      return {};
    }
  });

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

  function toggleGroup(id: string) {
    setOpenGroups((prev) => {
      // Accordion eksklusif: buka grup ini sambil menutup yang lain;
      // klik grup yang sedang terbuka → tutup semua.
      const next = prev[id] ? {} : { [id]: true };
      try {
        localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      } catch {
        /* abaikan */
      }
      return next;
    });
  }

  // Buka otomatis grup yang memuat rute aktif (mis. setelah refresh / deep-link).
  useEffect(() => {
    const g = NAV.find(
      (n) => n.kind === "group" && n.children.some((c) => c.to === location.pathname),
    );
    if (g && g.kind === "group") {
      // Eksklusif: buka grup aktif & tutup lainnya.
      setOpenGroups((prev) => (prev[g.id] ? prev : { [g.id]: true }));
    }
  }, [location.pathname]);

  // Esc menutup drawer sidebar di layar kecil.
  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  // Saring per-izin: item tunggal & anak grup; grup tanpa anak disembunyikan.
  const visibleNav = NAV.flatMap<NavNode>((n) => {
    if (n.kind === "item") return !n.permission || can(n.permission) ? [n] : [];
    const kids = n.children.filter((c) => !c.permission || can(c.permission));
    return kids.length ? [{ ...n, children: kids }] : [];
  });
  // Mode icon-rail (diciutkan): tampilkan semua daun rata + tooltip.
  const flatLeaves: NavLeafItem[] = visibleNav.flatMap((n) =>
    n.kind === "item" ? [n] : n.children,
  );

  const closeMobile = () => setMobileOpen(false);

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex h-full overflow-hidden bg-app text-ink">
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
                <p className="truncate text-[11px] text-ink-faint">v1 · desktop</p>
              </div>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-2">
          <div className="space-y-1">
            {collapsed
              ? // Icon-rail: semua daun rata (grup di-flatten), label via tooltip.
                flatLeaves.map((item) => (
                  <NavLeaf key={item.to} item={item} collapsed onNavigate={closeMobile} />
                ))
              : visibleNav.map((n) =>
                  n.kind === "item" ? (
                    <NavLeaf key={n.to} item={n} onNavigate={closeMobile} />
                  ) : (
                    (() => {
                      const open = openGroups[n.id] ?? false;
                      const hasActive = n.children.some((c) => c.to === location.pathname);
                      return (
                        <div key={n.id}>
                          <button
                            type="button"
                            onClick={() => toggleGroup(n.id)}
                            aria-expanded={open}
                            className={[
                              "flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition",
                              hasActive && !open
                                ? "font-semibold text-ink"
                                : "text-ink-muted hover:bg-subtle hover:text-ink",
                            ].join(" ")}
                          >
                            <n.Icon className="h-5 w-5 shrink-0" />
                            <span className="flex-1 truncate text-left">{n.label}</span>
                            {hasActive && !open && (
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500"
                                aria-hidden="true"
                              />
                            )}
                            <ChevronIcon
                              className={`h-4 w-4 shrink-0 text-ink-faint transition-transform ${
                                open ? "rotate-90" : ""
                              }`}
                            />
                          </button>
                          {open && (
                            <div className="ml-[1.4rem] mt-1 space-y-1 border-l border-line pl-2">
                              {n.children.map((c) => (
                                <NavLeaf key={c.to} item={c} indent onNavigate={closeMobile} />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ),
                )}
          </div>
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
            className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition hover:bg-subtle hover:text-ink"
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
function ChevronIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="m9 18 6-6-6-6" />
    </IconBase>
  );
}
function WarehouseIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 21V8l9-4 9 4v13" />
      <path d="M3 21h18" />
      <path d="M8 21v-6h8v6" />
      <path d="M8 13h8" />
    </IconBase>
  );
}
function SlidersIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
      <path d="M1 14h6M9 8h6M17 16h6" />
    </IconBase>
  );
}
function AlertIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </IconBase>
  );
}
function TrendingDownIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="m3 7 7 7 4-4 7 7" />
      <path d="M21 17v-5h-5" />
    </IconBase>
  );
}
function CalendarIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 2v4M16 2v4" />
      <path d="m9 15 2 2 4-4" />
    </IconBase>
  );
}
function WalletIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 7a2 2 0 0 1 2-2h14v4" />
      <path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6H6a3 3 0 0 1-3-3Z" />
      <path d="M17 13h.01" />
    </IconBase>
  );
}
function UserIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </IconBase>
  );
}
function DrawerIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 10h18" />
      <path d="M5 10 7 4h10l2 6" />
      <path d="M4 10v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M10 14h4" />
    </IconBase>
  );
}
function HistoryIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 3v5h5" />
      <path d="M3.05 13a9 9 0 1 0 2.13-5.66L3 8" />
      <path d="M12 7v5l3 2" />
    </IconBase>
  );
}
function ReceiptIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M4 3v18l2.5-1.5L9 21l2.5-1.5L14 21l2.5-1.5L19 21V3l-2.5 1.5L14 3l-2.5 1.5L9 3 6.5 4.5 4 3Z" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </IconBase>
  );
}
function TagIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </IconBase>
  );
}
