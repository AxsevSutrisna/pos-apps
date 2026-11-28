// Repo SQLite nyata (dipakai saat berjalan di dalam Tauri). Mencerminkan perilaku
// mock, tapi data persisten di file pos.db. Skema dibuat oleh migrasi Rust
// (src-tauri/migrations/0001_init.sql) yang dijalankan tauri-plugin-sql saat load.
//
// Catatan: tidak memakai transaksi eksplisit (BEGIN/COMMIT) karena plugin memakai
// connection pool — multi-statement txn lintas-koneksi tak terjamin. Untuk satu
// toko/satu pengguna, operasi berurutan sudah memadai.

import Database from "@tauri-apps/plugin-sql";
import { calcTotals, changeFor, lineTotal } from "@/domain/cart";
import { invoiceNumber } from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { hashPin, verifyPin } from "@/services/pin";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  PayMethod,
  PrinterConfig,
  Product,
  ProductRow,
  Role,
  SalesReport,
  StoreInfo,
  User,
} from "@/domain/types";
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

    async listProductsWithStock(): Promise<ProductRow[]> {
      // Satu query dengan derived table — hindari subquery berkorelasi per baris (N+1).
      const rows = await db.select<
        (Omit<ProductRow, "isActive"> & { isActive: number })[]
      >(
        `SELECT p.id, p.name, p.sku, p.unit, p.costPrice, p.sellPrice, p.isActive,
                c.name AS categoryName,
                bc.code AS barcode,
                COALESCE(st.stock, 0) AS stock
         FROM Product p
         LEFT JOIN Category c ON c.id = p.categoryId
         LEFT JOIN (SELECT productId, MIN(code) AS code FROM Barcode GROUP BY productId) bc
                ON bc.productId = p.id
         LEFT JOIN (SELECT productId, SUM(qty) AS stock FROM StockMovement GROUP BY productId) st
                ON st.productId = p.id
         ORDER BY p.name`,
      );
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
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
      return buildSalesReport(
        fromISO,
        toISO,
        sales,
        items,
        pays,
        (pid) => costMap.get(pid) ?? 0,
      );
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
    for (const u of DEMO_USERS) {
      const hash = await hashPin(u.pin);
      await db.execute(
        "INSERT INTO User (id, name, username, pinHash, role, isActive, createdAt) VALUES ($1, $2, $3, $4, $5, 1, $6)",
        [uid(), u.name, u.username, hash, u.role, nowIso()],
      );
    }
  }
}
