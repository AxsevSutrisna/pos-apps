// Repo in-memory untuk dev di browser (sebelum shell Tauri + SQLite ada).
// Perilakunya menyamai server actions versi lama: total dihitung ulang di sini,
// stok dilacak lewat ledger StockMovement, nama/harga di-snapshot di SaleItem.
// Data TIDAK persisten (hilang saat refresh) — hanya untuk mencoba UI.

import { calcTotals, changeFor, lineTotal, type CartLine } from "@/lib/cart";
import { invoiceNumber } from "@/lib/format";
import type {
  Barcode,
  Category,
  PayMethod,
  Payment,
  PrinterConfig,
  Product,
  ProductRow,
  Sale,
  SaleItem,
  SalesReport,
  StockMovement,
  StoreInfo,
  User,
} from "./types";

// User internal mock menyimpan PIN mentah — HANYA untuk dev di browser.
// Repo SQLite (increment 2) akan menyimpan hash PIN (PBKDF2/argon2), bukan ini.
interface MockUser extends User {
  pin: string;
}
import { SEED_CATALOG, SEED_STORE } from "./seedData";
import type {
  CreateSaleInput,
  NewProductInput,
  Repo,
  SaleWithItems,
} from "./repo";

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
    users: [
      { id: uid(), name: "Pemilik Toko", username: "owner", role: "OWNER", isActive: true, pin: "1234" },
      { id: uid(), name: "Admin Toko", username: "admin", role: "ADMIN", isActive: true, pin: "1111" },
      { id: uid(), name: "Kasir 1", username: "kasir", role: "CASHIER", isActive: true, pin: "0000" },
    ],
  };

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

    async getStockOnHand(productId) {
      return stockOf(productId);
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
            isActive: p.isActive,
            barcode: bc?.code ?? null,
            stock: stockOf(p.id),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async getCategories() {
      return [...db.categories].sort((a, b) => a.name.localeCompare(b.name));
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

      const revenue = inRange.reduce((x, sl) => x + sl.total, 0);
      const itemsSold = items.reduce((x, i) => x + i.qty, 0);
      const estProfit = items.reduce(
        (x, i) => x + (i.price - costOf(i.productId)) * i.qty,
        0,
      );

      const methodMap = new Map<PayMethod, { amount: number; count: number }>();
      for (const p of pays) {
        const m = methodMap.get(p.method) ?? { amount: 0, count: 0 };
        m.amount += p.amount;
        m.count += 1;
        methodMap.set(p.method, m);
      }
      const byMethod = [...methodMap.entries()].map(([method, v]) => ({
        method,
        amount: v.amount,
        count: v.count,
      }));

      const prodMap = new Map<string, { name: string; qty: number; revenue: number }>();
      for (const i of items) {
        const e = prodMap.get(i.productId) ?? { name: i.name, qty: 0, revenue: 0 };
        e.qty += i.qty;
        e.revenue += i.lineTotal;
        prodMap.set(i.productId, e);
      }
      const topProducts = [...prodMap.entries()]
        .map(([productId, v]) => ({
          productId,
          name: v.name,
          qty: v.qty,
          revenue: v.revenue,
        }))
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 5);

      const keyOf = (dt: Date) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const dayAgg = new Map<string, { revenue: number; count: number }>();
      for (const sl of inRange) {
        const k = keyOf(new Date(sl.at));
        const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
        e.revenue += sl.total;
        e.count += 1;
        dayAgg.set(k, e);
      }
      const daily: SalesReport["daily"] = [];
      const cursor = new Date(from);
      cursor.setHours(0, 0, 0, 0);
      const end = new Date(to);
      while (cursor.getTime() <= end.getTime()) {
        const k = keyOf(cursor);
        const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
        daily.push({ date: k, revenue: e.revenue, count: e.count });
        cursor.setDate(cursor.getDate() + 1);
      }

      const recent = [...inRange]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, 8)
        .map((sl) => ({ number: sl.number, at: sl.at, total: sl.total }));

      return {
        from: fromISO,
        to: toISO,
        salesCount: inRange.length,
        revenue,
        itemsSold,
        estProfit,
        byMethod,
        topProducts,
        daily,
        recent,
      };
    },

    async listUsers(): Promise<User[]> {
      return db.users
        .filter((u) => u.isActive)
        .map(({ pin: _pin, ...pub }) => pub);
    },

    async login(username: string, pin: string): Promise<User | null> {
      const u = db.users.find(
        (x) =>
          x.isActive &&
          x.username.toLowerCase() === username.trim().toLowerCase() &&
          x.pin === pin,
      );
      if (!u) return null;
      const { pin: _pin, ...pub } = u;
      return pub;
    },
  };
}
