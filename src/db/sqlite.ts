// Repo SQLite nyata (dipakai saat berjalan di dalam Tauri). Mencerminkan perilaku
// mock, tapi data persisten di file pos.db. Skema dibuat oleh migrasi Rust
// (src-tauri/migrations/0001_init.sql) yang dijalankan tauri-plugin-sql saat load.
//
// Catatan: tidak memakai transaksi eksplisit (BEGIN/COMMIT) karena plugin memakai
// connection pool — multi-statement txn lintas-koneksi tak terjamin. Untuk satu
// toko/satu pengguna, operasi berurutan sudah memadai.

import Database from "@tauri-apps/plugin-sql";
import { calcTotals, changeFor, lineTotal } from "@/lib/cart";
import { invoiceNumber } from "@/lib/format";
import { hashPin, verifyPin } from "@/lib/pin";
import { SEED_CATALOG, SEED_STORE } from "./seedData";
import type {
  Category,
  PayMethod,
  PrinterConfig,
  Product,
  ProductRow,
  Role,
  SalesReport,
  StoreInfo,
  User,
} from "./types";
import type { CreateSaleInput, NewProductInput, Repo, SaleWithItems } from "./repo";

const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

const PRODUCT_COLS =
  "p.id, p.name, p.sku, p.categoryId, p.unit, p.costPrice, p.sellPrice, p.taxRate, p.isActive";

interface ProductDbRow {
  id: string;
  name: string;
  sku: string | null;
  categoryId: string | null;
  unit: string;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: number;
}

function toProduct(r: ProductDbRow): Product {
  return {
    id: r.id,
    name: r.name,
    sku: r.sku,
    categoryId: r.categoryId,
    unit: r.unit,
    costPrice: r.costPrice,
    sellPrice: r.sellPrice,
    taxRate: r.taxRate,
    isActive: !!r.isActive,
  };
}

export async function createSqliteRepo(): Promise<Repo> {
  const db = await Database.load("sqlite:pos.db"); // migrasi dijalankan otomatis
  await seedIfEmpty(db);

  const stockOf = async (productId: string): Promise<number> => {
    const rows = await db.select<{ s: number }[]>(
      "SELECT COALESCE(SUM(qty),0) AS s FROM StockMovement WHERE productId = $1",
      [productId],
    );
    return rows[0]?.s ?? 0;
  };

  return {
    async findProductByCode(raw) {
      const code = raw.trim();
      if (!code) return null;
      const byBc = await db.select<ProductDbRow[]>(
        `SELECT ${PRODUCT_COLS} FROM Product p
         JOIN Barcode b ON b.productId = p.id
         WHERE b.code = $1 AND p.isActive = 1 LIMIT 1`,
        [code],
      );
      if (byBc[0]) return toProduct(byBc[0]);
      const other = await db.select<ProductDbRow[]>(
        `SELECT ${PRODUCT_COLS} FROM Product p
         WHERE p.isActive = 1 AND (p.sku = $1 OR p.name LIKE '%' || $1 || '%')
         ORDER BY p.name LIMIT 1`,
        [code],
      );
      return other[0] ? toProduct(other[0]) : null;
    },

    async getStockOnHand(productId) {
      return stockOf(productId);
    },

    async listProductsWithStock(): Promise<ProductRow[]> {
      const rows = await db.select<
        (Omit<ProductRow, "isActive"> & { isActive: number })[]
      >(
        `SELECT p.id, p.name, p.sku, p.unit, p.costPrice, p.sellPrice, p.isActive,
                c.name AS categoryName,
                (SELECT code FROM Barcode b WHERE b.productId = p.id ORDER BY code LIMIT 1) AS barcode,
                (SELECT COALESCE(SUM(qty),0) FROM StockMovement m WHERE m.productId = p.id) AS stock
         FROM Product p
         LEFT JOIN Category c ON c.id = p.categoryId
         ORDER BY p.name`,
      );
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
    },

    async getCategories(): Promise<Category[]> {
      return db.select<Category[]>("SELECT id, name FROM Category ORDER BY name");
    },

    async createProduct(input: NewProductInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");

      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku) {
        const d = await db.select<{ id: string }[]>(
          "SELECT id FROM Product WHERE sku = $1",
          [sku],
        );
        if (d[0]) throw new Error(`SKU "${sku}" sudah dipakai produk lain`);
      }
      if (barcode) {
        const d = await db.select<{ id: string }[]>(
          "SELECT id FROM Barcode WHERE code = $1",
          [barcode],
        );
        if (d[0]) throw new Error(`Barcode "${barcode}" sudah dipakai produk lain`);
      }

      let categoryId: string | null = null;
      const catName = input.categoryName?.trim();
      if (catName) {
        const ex = await db.select<{ id: string }[]>(
          "SELECT id FROM Category WHERE name = $1",
          [catName],
        );
        if (ex[0]) categoryId = ex[0].id;
        else {
          categoryId = uid();
          await db.execute(
            "INSERT INTO Category (id, name, createdAt) VALUES ($1, $2, $3)",
            [categoryId, catName, nowIso()],
          );
        }
      }

      const id = uid();
      const ts = nowIso();
      await db.execute(
        `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
        [
          id,
          name,
          sku,
          categoryId,
          input.unit?.trim() || "pcs",
          Math.round(input.costPrice),
          Math.round(input.sellPrice),
          0,
          ts,
          ts,
        ],
      );
      if (barcode) {
        await db.execute(
          "INSERT INTO Barcode (id, code, productId) VALUES ($1, $2, $3)",
          [uid(), barcode, id],
        );
      }
      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        await db.execute(
          "INSERT INTO StockMovement (id, productId, type, qty, ref, at) VALUES ($1, $2, 'OPNAME', $3, 'STOK-AWAL', $4)",
          [uid(), id, opening, nowIso()],
        );
      }
      return id;
    },

    async adjustStock(productId, delta, note) {
      const d = Math.round(delta);
      if (!Number.isFinite(d) || d === 0)
        throw new Error("Jumlah penyesuaian tidak boleh nol");
      const p = await db.select<{ id: string }[]>(
        "SELECT id FROM Product WHERE id = $1",
        [productId],
      );
      if (!p[0]) throw new Error("Produk tidak ditemukan");
      await db.execute(
        "INSERT INTO StockMovement (id, productId, type, qty, ref, at) VALUES ($1, $2, 'ADJUSTMENT', $3, $4, $5)",
        [uid(), productId, d, note?.trim() || "Penyesuaian manual", nowIso()],
      );
    },

    async createSale(input: CreateSaleInput): Promise<SaleWithItems> {
      if (!input.items.length) throw new Error("Keranjang kosong");
      const totals = calcTotals(input.items, input.orderDiscount ?? 0);
      const paid = input.payments.reduce((s, p) => s + p.amount, 0);
      if (paid < totals.total) throw new Error("Pembayaran kurang dari total");
      const change = changeFor(totals.total, paid);

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM Sale WHERE at >= $1",
        [startOfDay],
      );
      const number = invoiceNumber(now, (cnt[0]?.c ?? 0) + 1);
      const saleId = uid();
      const cashierId = input.cashierId ?? null;

      await db.execute(
        `INSERT INTO Sale (id, number, at, cashierId, status, subtotal, discount, tax, total, paid, change, note)
         VALUES ($1, $2, $3, $4, 'COMPLETED', $5, $6, $7, $8, $9, $10, $11)`,
        [
          saleId,
          number,
          iso,
          cashierId,
          totals.subtotal,
          totals.discount,
          totals.tax,
          totals.total,
          paid,
          change,
          input.note ?? null,
        ],
      );

      const items: SaleWithItems["items"] = [];
      for (const l of input.items) {
        const lt = lineTotal(l);
        await db.execute(
          "INSERT INTO SaleItem (id, saleId, productId, name, qty, price, discount, lineTotal) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
          [uid(), saleId, l.productId, l.name, l.qty, l.price, l.discount ?? 0, lt],
        );
        await db.execute(
          "INSERT INTO StockMovement (id, productId, type, qty, ref, at, userId) VALUES ($1, $2, 'SALE', $3, $4, $5, $6)",
          [uid(), l.productId, -l.qty, number, iso, cashierId],
        );
        items.push({ name: l.name, qty: l.qty, price: l.price, lineTotal: lt });
      }

      const paymentList: SaleWithItems["paymentList"] = [];
      for (const p of input.payments) {
        await db.execute(
          "INSERT INTO Payment (id, saleId, method, amount, at) VALUES ($1, $2, $3, $4, $5)",
          [uid(), saleId, p.method, p.amount, iso],
        );
        paymentList.push({ method: p.method, amount: p.amount });
      }

      return {
        id: saleId,
        number,
        at: iso,
        cashierId,
        status: "COMPLETED",
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change,
        note: input.note ?? null,
        items,
        paymentList,
      };
    },

    async getStore(): Promise<StoreInfo> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'store'",
      );
      if (r[0]) {
        try {
          return JSON.parse(r[0].value) as StoreInfo;
        } catch {
          /* fallback */
        }
      }
      return SEED_STORE;
    },

    async setStore(info: StoreInfo) {
      const val = JSON.stringify({
        name: info.name.trim() || "Toko",
        address: info.address?.trim() || undefined,
        phone: info.phone?.trim() || undefined,
      });
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('store', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getPrinterConfig(): Promise<PrinterConfig | null> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'printer'",
      );
      if (!r[0]) return null;
      try {
        return JSON.parse(r[0].value) as PrinterConfig;
      } catch {
        return null;
      }
    },

    async setPrinterConfig(cfg: PrinterConfig | null) {
      if (!cfg) {
        await db.execute("DELETE FROM Setting WHERE key = 'printer'");
        return;
      }
      const val = JSON.stringify({
        host: cfg.host.trim(),
        port: cfg.port || 9100,
        type: cfg.type,
        openDrawer: cfg.openDrawer,
      });
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('printer', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getSalesReport(fromISO: string, toISO: string): Promise<SalesReport> {
      const sales = await db.select<{ number: string; at: string; total: number }[]>(
        "SELECT number, at, total FROM Sale WHERE at >= $1 AND at <= $2 AND status = 'COMPLETED' ORDER BY at",
        [fromISO, toISO],
      );
      const items = await db.select<
        { productId: string; name: string; qty: number; price: number; lineTotal: number }[]
      >(
        `SELECT si.productId, si.name, si.qty, si.price, si.lineTotal
         FROM SaleItem si JOIN Sale s ON s.id = si.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status = 'COMPLETED'`,
        [fromISO, toISO],
      );
      const pays = await db.select<{ method: PayMethod; amount: number }[]>(
        `SELECT p.method, p.amount FROM Payment p JOIN Sale s ON s.id = p.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status = 'COMPLETED'`,
        [fromISO, toISO],
      );
      const costs = await db.select<{ id: string; costPrice: number }[]>(
        "SELECT id, costPrice FROM Product",
      );
      const costMap = new Map(costs.map((c) => [c.id, c.costPrice]));

      const revenue = sales.reduce((x, s) => x + s.total, 0);
      const itemsSold = items.reduce((x, i) => x + i.qty, 0);
      const estProfit = items.reduce(
        (x, i) => x + (i.price - (costMap.get(i.productId) ?? 0)) * i.qty,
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
        .map(([productId, v]) => ({ productId, name: v.name, qty: v.qty, revenue: v.revenue }))
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 5);

      const keyOf = (dt: Date) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const dayAgg = new Map<string, { revenue: number; count: number }>();
      for (const s of sales) {
        const k = keyOf(new Date(s.at));
        const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
        e.revenue += s.total;
        e.count += 1;
        dayAgg.set(k, e);
      }
      const daily: SalesReport["daily"] = [];
      const cursor = new Date(fromISO);
      cursor.setHours(0, 0, 0, 0);
      const end = new Date(toISO);
      while (cursor.getTime() <= end.getTime()) {
        const k = keyOf(cursor);
        const e = dayAgg.get(k) ?? { revenue: 0, count: 0 };
        daily.push({ date: k, revenue: e.revenue, count: e.count });
        cursor.setDate(cursor.getDate() + 1);
      }

      const recent = [...sales]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, 8)
        .map((s) => ({ number: s.number, at: s.at, total: s.total }));

      return {
        from: fromISO,
        to: toISO,
        salesCount: sales.length,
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
      const rows = await db.select<
        { id: string; name: string; username: string; role: Role; isActive: number }[]
      >("SELECT id, name, username, role, isActive FROM User WHERE isActive = 1 ORDER BY name");
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
    },

    async login(username: string, pin: string): Promise<User | null> {
      const rows = await db.select<
        {
          id: string;
          name: string;
          username: string;
          role: Role;
          isActive: number;
          pinHash: string;
        }[]
      >(
        "SELECT id, name, username, role, isActive, pinHash FROM User WHERE lower(username) = lower($1) AND isActive = 1 LIMIT 1",
        [username.trim()],
      );
      const u = rows[0];
      if (!u) return null;
      if (!(await verifyPin(pin, u.pinHash))) return null;
      return {
        id: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        isActive: !!u.isActive,
      };
    },
  };
}

// ---- Seed sekali (bila tabel kosong) dari sumber yang sama dengan mock ----

async function seedIfEmpty(db: Database): Promise<void> {
  const prod = await db.select<{ c: number }[]>("SELECT COUNT(*) AS c FROM Product");
  if ((prod[0]?.c ?? 0) === 0) {
    for (const [catName, list] of Object.entries(SEED_CATALOG)) {
      const catId = uid();
      await db.execute("INSERT INTO Category (id, name, createdAt) VALUES ($1, $2, $3)", [
        catId,
        catName,
        nowIso(),
      ]);
      for (const p of list) {
        const pid = uid();
        const ts = nowIso();
        await db.execute(
          `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
          [pid, p.name, p.sku, catId, p.unit ?? "pcs", p.cost, p.sell, p.taxRate ?? 0, ts, ts],
        );
        await db.execute("INSERT INTO Barcode (id, code, productId) VALUES ($1, $2, $3)", [
          uid(),
          p.barcode,
          pid,
        ]);
        if (p.stock > 0) {
          await db.execute(
            "INSERT INTO StockMovement (id, productId, type, qty, ref, at) VALUES ($1, $2, 'OPNAME', $3, 'SEED-STOK-AWAL', $4)",
            [uid(), pid, p.stock, nowIso()],
          );
        }
      }
    }
  }

  const store = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM Setting WHERE key = 'store'",
  );
  if ((store[0]?.c ?? 0) === 0) {
    await db.execute("INSERT INTO Setting (key, value) VALUES ('store', $1)", [
      JSON.stringify(SEED_STORE),
    ]);
  }

  const users = await db.select<{ c: number }[]>("SELECT COUNT(*) AS c FROM User");
  if ((users[0]?.c ?? 0) === 0) {
    const demo: { name: string; username: string; role: Role; pin: string }[] = [
      { name: "Pemilik Toko", username: "owner", role: "OWNER", pin: "1234" },
      { name: "Admin Toko", username: "admin", role: "ADMIN", pin: "1111" },
      { name: "Kasir 1", username: "kasir", role: "CASHIER", pin: "0000" },
    ];
    for (const u of demo) {
      const hash = await hashPin(u.pin);
      await db.execute(
        "INSERT INTO User (id, name, username, pinHash, role, isActive, createdAt) VALUES ($1, $2, $3, $4, $5, 1, $6)",
        [uid(), u.name, u.username, hash, u.role, nowIso()],
      );
    }
  }
}
