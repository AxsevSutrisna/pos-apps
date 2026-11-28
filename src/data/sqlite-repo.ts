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
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  PayMethod,
  Permission,
  PrinterConfig,
  Product,
  ProductRow,
  SalesReport,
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
  await seedRbac(db);
  await seedIfEmpty(db);

  // Peta roleId → daftar permission (sekali ambil, hindari N+1).
  const permissionsByRole = async (): Promise<Map<string, string[]>> => {
    const rows = await db.select<{ roleId: string; permissionKey: string }[]>(
      "SELECT roleId, permissionKey FROM RolePermission",
    );
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const list = map.get(r.roleId) ?? [];
      list.push(r.permissionKey);
      map.set(r.roleId, list);
    }
    return map;
  };

  type UserRow = {
    id: string;
    name: string;
    username: string;
    isActive: number;
    roleId: string | null;
    roleName: string | null;
    isSuperadmin: number | null;
  };
  const toUser = (u: UserRow, permMap: Map<string, string[]>): User => ({
    id: u.id,
    name: u.name,
    username: u.username,
    isActive: !!u.isActive,
    roleId: u.roleId ?? "",
    roleName: u.roleName ?? "—",
    isSuperadmin: !!u.isSuperadmin,
    permissions: u.isSuperadmin ? [] : u.roleId ? (permMap.get(u.roleId) ?? []) : [],
  });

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
        `SELECT p.id, p.name, p.sku, p.unit, p.costPrice, p.sellPrice, p.taxRate, p.isActive,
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
      // Hanya ambil HPP produk yang benar-benar terjual pada rentang — hindari
      // memuat seluruh katalog bila toko punya ribuan produk.
      const costs = await db.select<{ id: string; costPrice: number }[]>(
        `SELECT DISTINCT p.id, p.costPrice
         FROM Product p
         JOIN SaleItem si ON si.productId = p.id
         JOIN Sale s ON s.id = si.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status = 'COMPLETED'`,
        [fromISO, toISO],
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
      const rows = await db.select<UserRow[]>(
        `SELECT u.id, u.name, u.username, u.isActive, u.roleId,
                r.name AS roleName, r.isSuperadmin AS isSuperadmin
         FROM User u LEFT JOIN Role r ON r.id = u.roleId
         ORDER BY u.name`,
      );
      const permMap = await permissionsByRole();
      return rows.map((u) => toUser(u, permMap));
    },

    async login(username: string, pin: string): Promise<User | null> {
      const rows = await db.select<(UserRow & { pinHash: string })[]>(
        `SELECT u.id, u.name, u.username, u.isActive, u.pinHash, u.roleId,
                r.name AS roleName, r.isSuperadmin AS isSuperadmin
         FROM User u LEFT JOIN Role r ON r.id = u.roleId
         WHERE lower(u.username) = lower($1) AND u.isActive = 1 LIMIT 1`,
        [username.trim()],
      );
      const u = rows[0];
      if (!u) return null;
      if (!(await verifyPin(pin, u.pinHash))) return null;
      const permMap = await permissionsByRole();
      return toUser(u, permMap);
    },

    async listPermissions(): Promise<Permission[]> {
      return PERMISSIONS;
    },

    async listRoles(): Promise<RoleWithPermissions[]> {
      const roles = await db.select<
        { id: string; name: string; isSuperadmin: number; isSystem: number }[]
      >("SELECT id, name, isSuperadmin, isSystem FROM Role ORDER BY isSystem DESC, name");
      const permMap = await permissionsByRole();
      return roles.map((r) => ({
        id: r.id,
        name: r.name,
        isSuperadmin: !!r.isSuperadmin,
        isSystem: !!r.isSystem,
        permissions: permMap.get(r.id) ?? [],
      }));
    },

    async createRole(input: SaveRoleInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE lower(name) = lower($1)",
        [name],
      );
      if (dup[0]) throw new Error(`Peran "${name}" sudah ada`);
      const id = uid();
      await db.execute(
        "INSERT INTO Role (id, name, isSuperadmin, isSystem, createdAt) VALUES ($1, $2, 0, 0, $3)",
        [id, name, nowIso()],
      );
      for (const key of input.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [id, key],
        );
      }
      return id;
    },

    async updateRole(id: string, input: SaveRoleInput): Promise<void> {
      const rows = await db.select<{ isSuperadmin: number; isSystem: number }[]>(
        "SELECT isSuperadmin, isSystem FROM Role WHERE id = $1",
        [id],
      );
      const role = rows[0];
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSuperadmin) throw new Error("Peran Superadmin tidak dapat diubah");
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE lower(name) = lower($1) AND id != $2",
        [name, id],
      );
      if (dup[0]) throw new Error(`Peran "${name}" sudah ada`);
      if (!role.isSystem) {
        await db.execute("UPDATE Role SET name = $1 WHERE id = $2", [name, id]);
      }
      await db.execute("DELETE FROM RolePermission WHERE roleId = $1", [id]);
      for (const key of input.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [id, key],
        );
      }
    },

    async deleteRole(id: string): Promise<void> {
      const rows = await db.select<{ isSystem: number }[]>(
        "SELECT isSystem FROM Role WHERE id = $1",
        [id],
      );
      const role = rows[0];
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSystem) throw new Error("Peran bawaan tidak dapat dihapus");
      const inUse = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM User WHERE roleId = $1",
        [id],
      );
      if ((inUse[0]?.c ?? 0) > 0)
        throw new Error("Masih ada pengguna dengan peran ini");
      await db.execute("DELETE FROM Role WHERE id = $1", [id]);
    },

    async createUser(input: NewUserInput): Promise<string> {
      const name = input.name.trim();
      const username = input.username.trim().toLowerCase();
      if (!name || !username) throw new Error("Nama & username wajib diisi");
      if (!input.pin.trim()) throw new Error("PIN wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE lower(username) = lower($1)",
        [username],
      );
      if (dup[0]) throw new Error(`Username "${username}" sudah dipakai`);
      const roleExists = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE id = $1",
        [input.roleId],
      );
      if (!roleExists[0]) throw new Error("Peran tidak valid");
      const id = uid();
      const hash = await hashPin(input.pin.trim());
      await db.execute(
        "INSERT INTO User (id, name, username, pinHash, role, roleId, isActive, createdAt) VALUES ($1, $2, $3, $4, 'CASHIER', $5, 1, $6)",
        [id, name, username, hash, input.roleId, nowIso()],
      );
      return id;
    },

    async updateUser(input: UpdateUserInput): Promise<void> {
      const rows = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE id = $1",
        [input.id],
      );
      if (!rows[0]) throw new Error("Pengguna tidak ditemukan");
      if (input.name !== undefined && input.name.trim())
        await db.execute("UPDATE User SET name = $1 WHERE id = $2", [
          input.name.trim(),
          input.id,
        ]);
      if (input.roleId !== undefined) {
        const roleExists = await db.select<{ id: string }[]>(
          "SELECT id FROM Role WHERE id = $1",
          [input.roleId],
        );
        if (!roleExists[0]) throw new Error("Peran tidak valid");
        await db.execute("UPDATE User SET roleId = $1 WHERE id = $2", [
          input.roleId,
          input.id,
        ]);
      }
      if (input.isActive !== undefined)
        await db.execute("UPDATE User SET isActive = $1 WHERE id = $2", [
          input.isActive ? 1 : 0,
          input.id,
        ]);
      if (input.pin !== undefined && input.pin.trim()) {
        const hash = await hashPin(input.pin.trim());
        await db.execute("UPDATE User SET pinHash = $1 WHERE id = $2", [
          hash,
          input.id,
        ]);
      }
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

}

// ---- Seed RBAC: katalog permission, peran bawaan, backfill roleId, pengguna ----

async function seedRbac(db: Database): Promise<void> {
  // 1) Katalog permission (upsert agar label/module selalu sinkron dengan kode)
  for (const p of PERMISSIONS) {
    await db.execute(
      "INSERT INTO Permission (key, label, module) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET label = $4, module = $5",
      [p.key, p.label, p.module, p.label, p.module],
    );
  }

  // 2) Peran bawaan (insert bila belum ada; permission default hanya saat baru dibuat
  //    agar penyesuaian superadmin tidak tertimpa saat restart)
  for (const r of DEFAULT_ROLES) {
    const existing = await db.select<{ id: string }[]>(
      "SELECT id FROM Role WHERE name = $1",
      [r.name],
    );
    if (!existing[0]) {
      const roleId = uid();
      await db.execute(
        "INSERT INTO Role (id, name, isSuperadmin, isSystem, createdAt) VALUES ($1, $2, $3, 1, $4)",
        [roleId, r.name, r.isSuperadmin ? 1 : 0, nowIso()],
      );
      for (const key of r.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [roleId, key],
        );
      }
    }
  }

  const roleRows = await db.select<{ id: string; name: string }[]>(
    "SELECT id, name FROM Role",
  );
  const roleIdByName = new Map(roleRows.map((r) => [r.name, r.id]));
  const legacyMap: Record<string, string> = {
    OWNER: "Owner",
    ADMIN: "Admin",
    CASHIER: "Kasir",
  };

  // 3) Backfill roleId pengguna lama dari kolom `role` string
  const noRole = await db.select<{ id: string; role: string }[]>(
    "SELECT id, role FROM User WHERE roleId IS NULL",
  );
  for (const u of noRole) {
    const rid = roleIdByName.get(legacyMap[u.role] ?? "Kasir");
    if (rid) await db.execute("UPDATE User SET roleId = $1 WHERE id = $2", [rid, u.id]);
  }

  // 4) Seed pengguna
  const insertUser = async (
    name: string,
    username: string,
    pin: string,
    roleId: string,
  ) => {
    const hash = await hashPin(pin);
    await db.execute(
      "INSERT INTO User (id, name, username, pinHash, role, roleId, isActive, createdAt) VALUES ($1, $2, $3, $4, 'CASHIER', $5, 1, $6)",
      [uid(), name, username, hash, roleId, nowIso()],
    );
  };

  const count = await db.select<{ c: number }[]>("SELECT COUNT(*) AS c FROM User");
  if ((count[0]?.c ?? 0) === 0) {
    // Instalasi baru → seed semua pengguna demo
    for (const u of DEMO_USERS) {
      const roleId = roleIdByName.get(u.roleName);
      if (roleId) await insertUser(u.name, u.username, u.pin, roleId);
    }
  } else {
    // Instalasi lama → pastikan minimal 1 superadmin aktif tersedia
    const superRoleId = roleIdByName.get("Superadmin");
    const sa = DEMO_USERS.find((u) => u.roleName === "Superadmin");
    if (superRoleId && sa) {
      const hasSuper = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM User WHERE roleId = $1 AND isActive = 1",
        [superRoleId],
      );
      const exists = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE lower(username) = lower($1)",
        [sa.username],
      );
      if ((hasSuper[0]?.c ?? 0) === 0 && !exists[0]) {
        await insertUser(sa.name, sa.username, sa.pin, superRoleId);
      }
    }
  }
}
