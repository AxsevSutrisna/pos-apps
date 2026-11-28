// Repo in-memory untuk dev di browser (sebelum shell Tauri + SQLite ada).
// Perilakunya menyamai server actions versi lama: total dihitung ulang di sini,
// stok dilacak lewat ledger StockMovement, nama/harga di-snapshot di SaleItem.
// Data TIDAK persisten (hilang saat refresh) — hanya untuk mencoba UI.

import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import { invoiceNumber } from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  Barcode,
  Category,
  PayMethod,
  Payment,
  Permission,
  PrinterConfig,
  Product,
  ProductRow,
  Role,
  Sale,
  SaleItem,
  SalesReport,
  StockMovement,
  StoreInfo,
  User,
} from "@/domain/types";
import type {
  CreateSaleInput,
  NewProductInput,
  NewUserInput,
  Repo,
  RoleWithPermissions,
  SaleWithItems,
  SaveRoleInput,
  UpdateUserInput,
} from "./repo";

// Data internal mock (PIN mentah — HANYA dev browser; SQLite pakai hash PBKDF2).
interface MockRole extends Role {
  permissions: string[];
}
interface MockUser {
  id: string;
  name: string;
  username: string;
  isActive: boolean;
  roleId: string;
  pin: string;
}

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

interface Store {
  categories: Category[];
  products: Product[];
  barcodes: Barcode[];
  movements: StockMovement[];
  sales: Sale[];
  saleItems: SaleItem[];
  payments: Payment[];
  store: StoreInfo;
  printer: PrinterConfig | null;
  roles: MockRole[];
  users: MockUser[];
}

// Pengaturan (toko + printer) dipersisten ke localStorage agar bertahan saat
// refresh di browser dev. Data lain (produk/penjualan) tetap in-memory.
const SETTINGS_KEY = "pos.settings.v1";

function loadSettings(): { store: StoreInfo; printer: PrinterConfig | null } {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return { store: p.store ?? SEED_STORE, printer: p.printer ?? null };
    }
  } catch {
    /* localStorage tak tersedia → pakai default */
  }
  return { store: SEED_STORE, printer: null };
}

// PRNG kecil (xorshift32) berbenih tetap → transaksi contoh identik tiap load,
// sehingga laporan stabil saat dev di browser.
function makeRng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0xffffffff;
  };
}

// Isi beberapa transaksi contoh selama 7 hari terakhir (termasuk hari ini),
// agar modul Laporan langsung ada datanya di mode mock.
function seedSampleSales(s: Store) {
  if (!s.products.length) return;
  const rng = makeRng(20261128);
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  for (let d = 6; d >= 0; d--) {
    const salesToday = 2 + Math.floor(rng() * 3); // 2–4 transaksi/hari
    for (let n = 1; n <= salesToday; n++) {
      const at = new Date();
      at.setDate(at.getDate() - d);
      at.setHours(9 + Math.floor(rng() * 10), Math.floor(rng() * 60), 0, 0);

      const itemCount = 1 + Math.floor(rng() * 3); // 1–3 jenis
      const lines: CartLine[] = [];
      for (let i = 0; i < itemCount; i++) {
        const p = pick(s.products);
        if (lines.some((l) => l.productId === p.id)) continue;
        lines.push({
          productId: p.id,
          name: p.name,
          price: p.sellPrice,
          qty: 1 + Math.floor(rng() * 2), // 1–2
          taxRate: p.taxRate,
        });
      }
      if (!lines.length) continue;

      const totals = calcTotals(lines);
      const method: PayMethod =
        rng() < 0.7 ? "CASH" : rng() < 0.5 ? "QRIS" : "CARD";
      const paid =
        method === "CASH" ? Math.ceil(totals.total / 1000) * 1000 : totals.total;
      const number = invoiceNumber(at, n);
      const saleId = uid();
      const iso = at.toISOString();

      s.sales.push({
        id: saleId,
        number,
        at: iso,
        cashierId: null,
        status: "COMPLETED",
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change: changeFor(totals.total, paid),
        note: null,
      });
      for (const l of lines) {
        s.saleItems.push({
          id: uid(),
          saleId,
          productId: l.productId,
          name: l.name,
          qty: l.qty,
          price: l.price,
          discount: 0,
          lineTotal: lineTotal(l),
        });
        s.movements.push({
          id: uid(),
          productId: l.productId,
          type: "SALE",
          qty: -l.qty,
          ref: number,
          at: iso,
          userId: null,
        });
      }
      s.payments.push({ id: uid(), saleId, method, amount: paid, at: iso });
    }
  }
}

function seed(): Store {
  const settings = loadSettings();
  const s: Store = {
    categories: [],
    products: [],
    barcodes: [],
    movements: [],
    sales: [],
    saleItems: [],
    payments: [],
    store: settings.store,
    printer: settings.printer,
    roles: [],
    users: [],
  };

  // Peran bawaan + permission default
  const roleByName = new Map<string, MockRole>();
  for (const r of DEFAULT_ROLES) {
    const role: MockRole = {
      id: uid(),
      name: r.name,
      isSuperadmin: r.isSuperadmin,
      isSystem: r.isSystem,
      permissions: [...r.permissions],
    };
    s.roles.push(role);
    roleByName.set(r.name, role);
  }
  // Pengguna demo (dipetakan ke peran lewat roleName)
  for (const u of DEMO_USERS) {
    const role = roleByName.get(u.roleName) ?? s.roles[s.roles.length - 1];
    s.users.push({
      id: uid(),
      name: u.name,
      username: u.username,
      isActive: true,
      roleId: role.id,
      pin: u.pin,
    });
  }

  for (const [catName, items] of Object.entries(SEED_CATALOG)) {
    const category: Category = { id: uid(), name: catName };
    s.categories.push(category);
    for (const p of items) {
      const product: Product = {
        id: uid(),
        name: p.name,
        sku: p.sku,
        categoryId: category.id,
        unit: p.unit ?? "pcs",
        costPrice: p.cost,
        sellPrice: p.sell,
        taxRate: p.taxRate ?? 0,
        isActive: true,
      };
      s.products.push(product);
      s.barcodes.push({ id: uid(), code: p.barcode, productId: product.id });
      if (p.stock > 0) {
        s.movements.push({
          id: uid(),
          productId: product.id,
          type: "OPNAME",
          qty: p.stock,
          ref: "SEED-STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
    }
  }
  seedSampleSales(s);
  return s;
}

export function createMockRepo(): Repo {
  const db = seed();

  const persistSettings = () => {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ store: db.store, printer: db.printer }),
      );
    } catch {
      /* abaikan bila localStorage tak tersedia */
    }
  };

  const stockOf = (productId: string) =>
    db.movements
      .filter((m) => m.productId === productId)
      .reduce((sum, m) => sum + m.qty, 0);

  const roleOf = (roleId: string) => db.roles.find((r) => r.id === roleId);
  const toPublicUser = (u: MockUser): User => {
    const role = roleOf(u.roleId);
    return {
      id: u.id,
      name: u.name,
      username: u.username,
      isActive: u.isActive,
      roleId: u.roleId,
      roleName: role?.name ?? "—",
      isSuperadmin: role?.isSuperadmin ?? false,
      permissions: role?.isSuperadmin ? [] : [...(role?.permissions ?? [])],
    };
  };

  return {
    async findProductByCode(raw) {
      const code = raw.trim();
      if (!code) return null;
      const bc = db.barcodes.find((b) => b.code === code);
      if (bc) {
        const p = db.products.find((x) => x.id === bc.productId && x.isActive);
        if (p) return p;
      }
      const lower = code.toLowerCase();
      return (
        db.products.find(
          (p) =>
            p.isActive &&
            (p.sku === code || p.name.toLowerCase().includes(lower)),
        ) ?? null
      );
    },

    async listProductsWithStock(): Promise<ProductRow[]> {
      return db.products
        .map((p) => {
          const cat = db.categories.find((c) => c.id === p.categoryId);
          const bc = db.barcodes.find((b) => b.productId === p.id);
          return {
            id: p.id,
            name: p.name,
            sku: p.sku,
            unit: p.unit,
            categoryName: cat?.name ?? null,
            costPrice: p.costPrice,
            sellPrice: p.sellPrice,
            taxRate: p.taxRate,
            isActive: p.isActive,
            barcode: bc?.code ?? null,
            stock: stockOf(p.id),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createProduct(input: NewProductInput) {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");

      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku && db.products.some((p) => p.sku === sku))
        throw new Error(`SKU "${sku}" sudah dipakai produk lain`);
      if (barcode && db.barcodes.some((b) => b.code === barcode))
        throw new Error(`Barcode "${barcode}" sudah dipakai produk lain`);

      let categoryId: string | null = null;
      const catName = input.categoryName?.trim();
      if (catName) {
        let cat = db.categories.find((c) => c.name === catName);
        if (!cat) {
          cat = { id: uid(), name: catName };
          db.categories.push(cat);
        }
        categoryId = cat.id;
      }

      const product: Product = {
        id: uid(),
        name,
        sku,
        categoryId,
        unit: input.unit?.trim() || "pcs",
        costPrice: Math.round(input.costPrice),
        sellPrice: Math.round(input.sellPrice),
        taxRate: 0,
        isActive: true,
      };
      db.products.push(product);
      if (barcode)
        db.barcodes.push({ id: uid(), code: barcode, productId: product.id });

      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        db.movements.push({
          id: uid(),
          productId: product.id,
          type: "OPNAME",
          qty: opening,
          ref: "STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
      return product.id;
    },

    async adjustStock(productId, delta, note) {
      const d = Math.round(delta);
      if (!Number.isFinite(d) || d === 0)
        throw new Error("Jumlah penyesuaian tidak boleh nol");
      if (!db.products.some((p) => p.id === productId))
        throw new Error("Produk tidak ditemukan");
      db.movements.push({
        id: uid(),
        productId,
        type: "ADJUSTMENT",
        qty: d,
        ref: note?.trim() || "Penyesuaian manual",
        at: new Date().toISOString(),
        userId: null,
      });
    },

    async createSale(input: CreateSaleInput): Promise<SaleWithItems> {
      if (!input.items.length) throw new Error("Keranjang kosong");
      const totals = calcTotals(input.items, input.orderDiscount ?? 0);
      const paid = input.payments.reduce((sum, p) => sum + p.amount, 0);
      if (paid < totals.total) throw new Error("Pembayaran kurang dari total");
      const change = changeFor(totals.total, paid);

      const now = new Date();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seqToday =
        db.sales.filter((s) => new Date(s.at).getTime() >= startOfDay).length + 1;
      const number = invoiceNumber(now, seqToday);

      const sale: Sale = {
        id: uid(),
        number,
        at: now.toISOString(),
        cashierId: input.cashierId ?? null,
        status: "COMPLETED",
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change,
        note: input.note ?? null,
      };
      db.sales.push(sale);

      const items = input.items.map((l: CartLine) => {
        const si: SaleItem = {
          id: uid(),
          saleId: sale.id,
          productId: l.productId,
          name: l.name,
          qty: l.qty,
          price: l.price,
          discount: l.discount ?? 0,
          lineTotal: lineTotal(l),
        };
        db.saleItems.push(si);
        db.movements.push({
          id: uid(),
          productId: l.productId,
          type: "SALE",
          qty: -l.qty,
          ref: number,
          at: now.toISOString(),
          userId: input.cashierId ?? null,
        });
        return { name: si.name, qty: si.qty, price: si.price, lineTotal: si.lineTotal };
      });

      const paymentList = input.payments.map((p) => {
        db.payments.push({
          id: uid(),
          saleId: sale.id,
          method: p.method,
          amount: p.amount,
          at: now.toISOString(),
        });
        return { method: p.method, amount: p.amount };
      });

      return { ...sale, items, paymentList };
    },

    async getStore() {
      return db.store;
    },

    async setStore(info: StoreInfo) {
      db.store = {
        name: info.name.trim() || "Toko",
        address: info.address?.trim() || undefined,
        phone: info.phone?.trim() || undefined,
      };
      persistSettings();
    },

    async getPrinterConfig() {
      return db.printer;
    },

    async setPrinterConfig(cfg: PrinterConfig | null) {
      db.printer = cfg
        ? {
            host: cfg.host.trim(),
            port: cfg.port || 9100,
            type: cfg.type,
            openDrawer: cfg.openDrawer,
          }
        : null;
      persistSettings();
    },

    async getSalesReport(fromISO: string, toISO: string): Promise<SalesReport> {
      const from = new Date(fromISO).getTime();
      const to = new Date(toISO).getTime();
      const inRange = db.sales.filter((sl) => {
        const t = new Date(sl.at).getTime();
        return t >= from && t <= to;
      });
      const ids = new Set(inRange.map((sl) => sl.id));
      const items = db.saleItems.filter((i) => ids.has(i.saleId));
      const pays = db.payments.filter((p) => ids.has(p.saleId));
      const costOf = (pid: string) =>
        db.products.find((p) => p.id === pid)?.costPrice ?? 0;
      return buildSalesReport(fromISO, toISO, inRange, items, pays, costOf);
    },

    async listUsers(): Promise<User[]> {
      return db.users.map(toPublicUser);
    },

    async login(username: string, pin: string): Promise<User | null> {
      const u = db.users.find(
        (x) =>
          x.isActive &&
          x.username.toLowerCase() === username.trim().toLowerCase() &&
          x.pin === pin,
      );
      return u ? toPublicUser(u) : null;
    },

    async listPermissions(): Promise<Permission[]> {
      return PERMISSIONS;
    },

    async listRoles(): Promise<RoleWithPermissions[]> {
      return db.roles.map((r) => ({
        id: r.id,
        name: r.name,
        isSuperadmin: r.isSuperadmin,
        isSystem: r.isSystem,
        permissions: [...r.permissions],
      }));
    },

    async createRole(input: SaveRoleInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      if (db.roles.some((r) => r.name.toLowerCase() === name.toLowerCase()))
        throw new Error(`Peran "${name}" sudah ada`);
      const role: MockRole = {
        id: uid(),
        name,
        isSuperadmin: false,
        isSystem: false,
        permissions: [...input.permissions],
      };
      db.roles.push(role);
      return role.id;
    },

    async updateRole(id: string, input: SaveRoleInput): Promise<void> {
      const role = db.roles.find((r) => r.id === id);
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSuperadmin)
        throw new Error("Peran Superadmin tidak dapat diubah");
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      if (
        db.roles.some(
          (r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase(),
        )
      )
        throw new Error(`Peran "${name}" sudah ada`);
      if (!role.isSystem) role.name = name; // peran bawaan tak boleh ganti nama
      role.permissions = [...input.permissions];
    },

    async deleteRole(id: string): Promise<void> {
      const role = db.roles.find((r) => r.id === id);
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSystem) throw new Error("Peran bawaan tidak dapat dihapus");
      if (db.users.some((u) => u.roleId === id))
        throw new Error("Masih ada pengguna dengan peran ini");
      db.roles = db.roles.filter((r) => r.id !== id);
    },

    async createUser(input: NewUserInput): Promise<string> {
      const name = input.name.trim();
      const username = input.username.trim().toLowerCase();
      if (!name || !username) throw new Error("Nama & username wajib diisi");
      if (!input.pin.trim()) throw new Error("PIN wajib diisi");
      if (db.users.some((u) => u.username.toLowerCase() === username))
        throw new Error(`Username "${username}" sudah dipakai`);
      if (!db.roles.some((r) => r.id === input.roleId))
        throw new Error("Peran tidak valid");
      const u: MockUser = {
        id: uid(),
        name,
        username,
        isActive: true,
        roleId: input.roleId,
        pin: input.pin.trim(),
      };
      db.users.push(u);
      return u.id;
    },

    async updateUser(input: UpdateUserInput): Promise<void> {
      const u = db.users.find((x) => x.id === input.id);
      if (!u) throw new Error("Pengguna tidak ditemukan");
      if (input.name !== undefined) u.name = input.name.trim() || u.name;
      if (input.roleId !== undefined) {
        if (!db.roles.some((r) => r.id === input.roleId))
          throw new Error("Peran tidak valid");
        u.roleId = input.roleId;
      }
      if (input.isActive !== undefined) u.isActive = input.isActive;
      if (input.pin !== undefined && input.pin.trim()) u.pin = input.pin.trim();
    },
  };
}
