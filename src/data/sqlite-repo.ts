// Repo SQLite nyata (dipakai saat berjalan di dalam Tauri). Mencerminkan perilaku
// mock, tapi data persisten di file pos.db. Skema dibuat oleh migrasi Rust
// (src-tauri/migrations/0001_init.sql) yang dijalankan tauri-plugin-sql saat load.
//
// Catatan: tidak memakai transaksi eksplisit (BEGIN/COMMIT) karena plugin memakai
// connection pool — multi-statement txn lintas-koneksi tak terjamin. Untuk satu
// toko/satu pengguna, operasi berurutan sudah memadai.

import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { calcTotals, changeFor, lineTotal } from "@/domain/cart";
import { invoiceNumber, purchaseNumber } from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { hashPin, verifyPin } from "@/services/pin";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  PayMethod,
  Permission,
  PrinterConfig,
  ProductWithVariants,
  PurchaseRow,
  SalesReport,
  StockLedgerRow,
  StoreInfo,
  Supplier,
  User,
  VariantRow,
} from "@/domain/types";
import type {
  CreatePurchaseInput,
  CreateSaleInput,
  NewProductInput,
  NewUserInput,
  NewVariantInput,
  Repo,
  RoleWithPermissions,
  SaleWithItems,
  SaveRoleInput,
  UpdateUserInput,
  UpdateVariantInput,
} from "./repo";

const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

// Id gudang default dari migrasi 0004 (dipakai saat belum ada pilihan gudang).
const DEFAULT_WAREHOUSE_ID = "wh-default";

// Baris varian terhitung (alias kolom seragam agar satu mapper dipakai ulang).
interface VariantDbRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  categoryName: string | null;
  costPrice: number;
  sellPrice: number;
  taxRate: number;
  isActive: number;
  stock: number;
}

function toVariantRow(r: VariantDbRow): VariantRow {
  return {
    id: r.variantId,
    productId: r.productId,
    productName: r.productName,
    variantName: r.variantName,
    sku: r.sku,
    barcode: r.barcode,
    unit: r.unit,
    categoryName: r.categoryName,
    costPrice: r.costPrice,
    sellPrice: r.sellPrice,
    taxRate: r.taxRate,
    isActive: !!r.isActive,
    stock: r.stock,
  };
}

// Derived table stok per varian (hindari subquery berkorelasi / N+1).
const VARIANT_STOCK_JOIN =
  "LEFT JOIN (SELECT variantId, SUM(qty) AS stock FROM StockMovement WHERE variantId IS NOT NULL GROUP BY variantId) st ON st.variantId = v.id";
// Barcode tunggal per varian (MIN agar deterministik bila >1).
const VARIANT_BC_JOIN =
  "LEFT JOIN (SELECT variantId, MIN(code) AS code FROM Barcode WHERE variantId IS NOT NULL GROUP BY variantId) bc ON bc.variantId = v.id";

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
      const baseUnit = input.unit?.trim() || "pcs";
      await db.execute(
        `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
        [
          id,
          name,
          sku,
          categoryId,
          baseUnit,
          Math.round(input.costPrice),
          Math.round(input.sellPrice),
          0,
          ts,
          ts,
        ],
      );
      // Satuan dasar produk (konversi; stok disimpan dalam satuan ini).
      await db.execute(
        `INSERT INTO ProductUnit (id, productId, name, factor, isBase, isActive, createdAt)
         VALUES ($1, $2, $3, 1, 1, 1, $4)`,
        [uid(), id, baseUnit, ts],
      );
      // Setiap produk punya 1 varian default (unit jual/stok). Fondasi P1.
      const variantId = uid();
      await db.execute(
        `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, createdAt)
         VALUES ($1, $2, 'Default', $3, $4, $5, $6, 1, $7)`,
        [variantId, id, sku, Math.round(input.costPrice), Math.round(input.sellPrice), 0, ts],
      );
      if (barcode) {
        await db.execute(
          "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
          [uid(), barcode, id, variantId],
        );
      }
      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        await db.execute(
          "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'OPNAME', $5, 'STOK-AWAL', $6)",
          [uid(), id, variantId, DEFAULT_WAREHOUSE_ID, opening, nowIso()],
        );
      }
      return id;
    },

    async listCatalog(): Promise<ProductWithVariants[]> {
      const rows = await db.select<(VariantDbRow & { productActive: number })[]>(
        `SELECT v.id AS variantId, v.productId, p.name AS productName, v.name AS variantName,
                v.sku, v.costPrice, v.sellPrice, v.taxRate, v.isActive,
                p.isActive AS productActive, p.unit, c.name AS categoryName,
                bc.code AS barcode, COALESCE(st.stock, 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_BC_JOIN}
         ${VARIANT_STOCK_JOIN}
         ORDER BY p.name, v.name`,
      );
      const byProduct = new Map<string, ProductWithVariants>();
      for (const r of rows) {
        let prod = byProduct.get(r.productId);
        if (!prod) {
          prod = {
            id: r.productId,
            name: r.productName,
            categoryName: r.categoryName,
            unit: r.unit,
            isActive: !!r.productActive,
            variants: [],
            units: [],
          };
          byProduct.set(r.productId, prod);
        }
        prod.variants.push(toVariantRow(r));
      }
      // Satuan per produk (1 query terpisah agar tak menggandakan baris varian).
      const unitRows = await db.select<
        { id: string; productId: string; name: string; factor: number; isBase: number }[]
      >(
        `SELECT id, productId, name, factor, isBase FROM ProductUnit
         WHERE isActive = 1 ORDER BY isBase DESC, factor, name`,
      );
      for (const u of unitRows) {
        byProduct.get(u.productId)?.units.push({
          id: u.id,
          name: u.name,
          factor: u.factor,
          isBase: !!u.isBase,
        });
      }
      return [...byProduct.values()];
    },

    async findVariantByCode(raw): Promise<VariantRow | null> {
      const code = raw.trim();
      if (!code) return null;
      // 1) Cocokkan barcode persis.
      const byBc = await db.select<VariantDbRow[]>(
        `SELECT v.id AS variantId, v.productId, p.name AS productName, v.name AS variantName,
                v.sku, b.code AS barcode, p.unit, c.name AS categoryName,
                v.costPrice, v.sellPrice, v.taxRate, v.isActive,
                COALESCE(st.stock, 0) AS stock
         FROM Barcode b
         JOIN ProductVariant v ON v.id = b.variantId
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_STOCK_JOIN}
         WHERE b.code = $1 AND v.isActive = 1 AND p.isActive = 1
         LIMIT 1`,
        [code],
      );
      if (byBc[0]) return toVariantRow(byBc[0]);
      // 2) Fallback: SKU persis atau nama produk/varian mengandung teks.
      const other = await db.select<VariantDbRow[]>(
        `SELECT v.id AS variantId, v.productId, p.name AS productName, v.name AS variantName,
                v.sku, bc.code AS barcode, p.unit, c.name AS categoryName,
                v.costPrice, v.sellPrice, v.taxRate, v.isActive,
                COALESCE(st.stock, 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_BC_JOIN}
         ${VARIANT_STOCK_JOIN}
         WHERE v.isActive = 1 AND p.isActive = 1
           AND (v.sku = $1 OR p.name LIKE '%' || $1 || '%' OR v.name LIKE '%' || $1 || '%')
         ORDER BY p.name, v.name
         LIMIT 1`,
        [code],
      );
      return other[0] ? toVariantRow(other[0]) : null;
    },

    async createVariant(productId, input: NewVariantInput): Promise<string> {
      const name = input.name.trim() || "Default";
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");
      const prod = await db.select<{ id: string }[]>(
        "SELECT id FROM Product WHERE id = $1",
        [productId],
      );
      if (!prod[0]) throw new Error("Produk tidak ditemukan");

      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku) {
        const d = await db.select<{ id: string }[]>(
          "SELECT id FROM ProductVariant WHERE sku = $1",
          [sku],
        );
        if (d[0]) throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
      }
      if (barcode) {
        const d = await db.select<{ id: string }[]>(
          "SELECT id FROM Barcode WHERE code = $1",
          [barcode],
        );
        if (d[0]) throw new Error(`Barcode "${barcode}" sudah dipakai`);
      }

      const id = uid();
      const ts = nowIso();
      await db.execute(
        `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, createdAt)
         VALUES ($1, $2, $3, $4, $5, $6, 0, 1, $7)`,
        [id, productId, name, sku, Math.round(input.costPrice), Math.round(input.sellPrice), ts],
      );
      if (barcode) {
        await db.execute(
          "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
          [uid(), barcode, productId, id],
        );
      }
      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        await db.execute(
          "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'OPNAME', $5, 'STOK-AWAL', $6)",
          [uid(), productId, id, DEFAULT_WAREHOUSE_ID, opening, ts],
        );
      }
      return id;
    },

    async updateVariant(input: UpdateVariantInput): Promise<void> {
      const rows = await db.select<{ productId: string }[]>(
        "SELECT productId FROM ProductVariant WHERE id = $1",
        [input.id],
      );
      if (!rows[0]) throw new Error("Varian tidak ditemukan");
      const productId = rows[0].productId;

      if (input.name !== undefined && input.name.trim())
        await db.execute("UPDATE ProductVariant SET name = $1 WHERE id = $2", [
          input.name.trim(),
          input.id,
        ]);
      if (input.costPrice !== undefined)
        await db.execute("UPDATE ProductVariant SET costPrice = $1 WHERE id = $2", [
          Math.round(Math.max(0, input.costPrice)),
          input.id,
        ]);
      if (input.sellPrice !== undefined)
        await db.execute("UPDATE ProductVariant SET sellPrice = $1 WHERE id = $2", [
          Math.round(Math.max(0, input.sellPrice)),
          input.id,
        ]);
      if (input.isActive !== undefined)
        await db.execute("UPDATE ProductVariant SET isActive = $1 WHERE id = $2", [
          input.isActive ? 1 : 0,
          input.id,
        ]);
      if (input.sku !== undefined) {
        const sku = input.sku?.trim() || null;
        if (sku) {
          const d = await db.select<{ id: string }[]>(
            "SELECT id FROM ProductVariant WHERE sku = $1 AND id != $2",
            [sku, input.id],
          );
          if (d[0]) throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        }
        await db.execute("UPDATE ProductVariant SET sku = $1 WHERE id = $2", [sku, input.id]);
      }
      if (input.barcode !== undefined) {
        const barcode = input.barcode?.trim() || null;
        if (barcode) {
          const d = await db.select<{ id: string }[]>(
            "SELECT id FROM Barcode WHERE code = $1 AND variantId != $2",
            [barcode, input.id],
          );
          if (d[0]) throw new Error(`Barcode "${barcode}" sudah dipakai`);
        }
        await db.execute("DELETE FROM Barcode WHERE variantId = $1", [input.id]);
        if (barcode)
          await db.execute(
            "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
            [uid(), barcode, productId, input.id],
          );
      }
    },

    async deleteVariant(id: string): Promise<void> {
      const rows = await db.select<{ productId: string }[]>(
        "SELECT productId FROM ProductVariant WHERE id = $1",
        [id],
      );
      if (!rows[0]) throw new Error("Varian tidak ditemukan");
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM ProductVariant WHERE productId = $1",
        [rows[0].productId],
      );
      if ((cnt[0]?.c ?? 0) <= 1)
        throw new Error("Produk harus punya minimal 1 varian");
      const used = await db.select<{ x: number }[]>(
        "SELECT 1 AS x FROM SaleItem WHERE variantId = $1 LIMIT 1",
        [id],
      );
      if (used[0]) throw new Error("Varian sudah dipakai transaksi — nonaktifkan saja");
      await db.execute("DELETE FROM Barcode WHERE variantId = $1", [id]);
      await db.execute("DELETE FROM StockMovement WHERE variantId = $1", [id]);
      await db.execute("DELETE FROM ProductVariant WHERE id = $1", [id]);
    },

    async adjustVariantStock(variantId, delta, note): Promise<void> {
      const d = Math.round(delta);
      if (!Number.isFinite(d) || d === 0)
        throw new Error("Jumlah penyesuaian tidak boleh nol");
      const rows = await db.select<{ productId: string }[]>(
        "SELECT productId FROM ProductVariant WHERE id = $1",
        [variantId],
      );
      if (!rows[0]) throw new Error("Varian tidak ditemukan");
      await db.execute(
        "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'ADJUSTMENT', $5, $6, $7)",
        [uid(), rows[0].productId, variantId, DEFAULT_WAREHOUSE_ID, d, note?.trim() || "Penyesuaian manual", nowIso()],
      );
    },

    async listStockLedger(limit = 200): Promise<StockLedgerRow[]> {
      return db.select<StockLedgerRow[]>(
        `SELECT m.id, m.at, m.type, m.qty, m.ref,
                p.name AS productName,
                COALESCE(v.name, '—') AS variantName,
                p.unit AS unitName,
                u.name AS userName
         FROM StockMovement m
         JOIN Product p ON p.id = m.productId
         LEFT JOIN ProductVariant v ON v.id = m.variantId
         LEFT JOIN User u ON u.id = m.userId
         ORDER BY m.at DESC, m.rowid DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async addProductUnit(productId, input): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama satuan wajib diisi");
      const factor = Math.round(input.factor);
      if (!Number.isFinite(factor) || factor < 1)
        throw new Error("Faktor konversi harus bilangan ≥ 1");
      const prod = await db.select<{ id: string }[]>(
        "SELECT id FROM Product WHERE id = $1",
        [productId],
      );
      if (!prod[0]) throw new Error("Produk tidak ditemukan");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM ProductUnit WHERE productId = $1 AND lower(name) = lower($2) AND isActive = 1",
        [productId, name],
      );
      if (dup[0]) throw new Error(`Satuan "${name}" sudah ada`);
      const id = uid();
      await db.execute(
        "INSERT INTO ProductUnit (id, productId, name, factor, isBase, isActive, createdAt) VALUES ($1, $2, $3, $4, 0, 1, $5)",
        [id, productId, name, factor, nowIso()],
      );
      return id;
    },

    async deleteProductUnit(id: string): Promise<void> {
      const rows = await db.select<{ isBase: number }[]>(
        "SELECT isBase FROM ProductUnit WHERE id = $1",
        [id],
      );
      if (!rows[0]) throw new Error("Satuan tidak ditemukan");
      if (rows[0].isBase) throw new Error("Satuan dasar tidak dapat dihapus");
      // SaleItem menyimpan snapshot satuan (bukan FK) → histori aman.
      await db.execute("DELETE FROM ProductUnit WHERE id = $1", [id]);
    },

    async createSale(input: CreateSaleInput): Promise<SaleWithItems> {
      if (!input.items.length) throw new Error("Keranjang kosong");

      // Gabungkan kebutuhan per VARIAN dalam SATUAN DASAR (qty × unitFactor).
      const need = new Map<string, { name: string; qty: number }>();
      for (const l of input.items) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error(`Jumlah tidak valid untuk "${l.name}"`);
        const base = l.qty * (l.unitFactor || 1);
        const e = need.get(l.variantId) ?? { name: l.name, qty: 0 };
        e.qty += base;
        need.set(l.variantId, e);
      }

      // HPP (snapshot) + stok tersedia PER VARIAN — 1 query.
      const ids = [...need.keys()];
      const ph = ids.map((_, i) => `$${i + 1}`).join(", ");
      const infoRows = await db.select<
        { id: string; productId: string; costPrice: number; stock: number }[]
      >(
        `SELECT v.id, v.productId, v.costPrice, COALESCE(SUM(m.qty), 0) AS stock
         FROM ProductVariant v
         LEFT JOIN StockMovement m ON m.variantId = v.id
         WHERE v.id IN (${ph})
         GROUP BY v.id, v.productId, v.costPrice`,
        ids,
      );
      const info = new Map(infoRows.map((r) => [r.id, r]));

      // Validasi: varian ada & stok cukup (anti-oversell).
      const shortages: string[] = [];
      for (const [vid, n] of need) {
        const row = info.get(vid);
        if (!row) throw new Error(`Varian "${n.name}" tidak ditemukan`);
        if (n.qty > row.stock)
          shortages.push(`${n.name} (minta ${n.qty}, stok ${row.stock})`);
      }
      if (shortages.length)
        throw new Error(`Stok tidak cukup untuk: ${shortages.join("; ")}`);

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

      // Siapkan semua baris di TS (satu sumber kebenaran perhitungan), lalu tulis
      // ATOMIK lewat command Rust `create_sale_tx` — satu transaksi SQLite pada
      // pool milik plugin. Semua baris tersimpan, atau tak satu pun (rollback).
      const items: SaleWithItems["items"] = [];
      const itemRows: {
        id: string;
        saleId: string;
        productId: string;
        variantId: string;
        name: string;
        qty: number;
        price: number;
        cost: number;
        unitName: string;
        unitFactor: number;
        discount: number;
        lineTotal: number;
      }[] = [];
      const movementRows: {
        id: string;
        productId: string;
        variantId: string;
        warehouseId: string;
        qty: number;
        ref: string;
        at: string;
        userId: string | null;
      }[] = [];
      for (const l of input.items) {
        const lt = lineTotal(l);
        const row = info.get(l.variantId);
        if (!row) throw new Error(`Varian "${l.name}" tidak ditemukan`);
        const factor = l.unitFactor || 1;
        itemRows.push({
          id: uid(),
          saleId,
          productId: row.productId,
          variantId: l.variantId,
          name: l.name,
          qty: l.qty, // dalam satuan terjual
          price: l.price, // per satuan terjual
          cost: row.costPrice * factor, // HPP per satuan terjual (dasar × faktor)
          unitName: l.unitName,
          unitFactor: factor,
          discount: l.discount ?? 0,
          lineTotal: lt,
        });
        movementRows.push({
          id: uid(),
          productId: row.productId,
          variantId: l.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          qty: -(l.qty * factor), // kurangi stok dalam satuan dasar
          ref: number,
          at: iso,
          userId: cashierId,
        });
        items.push({ name: l.name, qty: l.qty, price: l.price, lineTotal: lt });
      }

      const paymentList: SaleWithItems["paymentList"] = input.payments.map((p) => ({
        method: p.method,
        amount: p.amount,
      }));
      const paymentRows = input.payments.map((p) => ({
        id: uid(),
        saleId,
        method: p.method,
        amount: p.amount,
        at: iso,
      }));

      await invoke("create_sale_tx", {
        payload: {
          sale: {
            id: saleId,
            number,
            at: iso,
            cashierId,
            subtotal: totals.subtotal,
            discount: totals.discount,
            tax: totals.tax,
            total: totals.total,
            paid,
            change,
            note: input.note ?? null,
          },
          items: itemRows,
          movements: movementRows,
          payments: paymentRows,
        },
      });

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

    async listSuppliers(): Promise<Supplier[]> {
      const rows = await db.select<
        { id: string; name: string; phone: string | null; address: string | null; isActive: number }[]
      >("SELECT id, name, phone, address, isActive FROM Supplier WHERE isActive = 1 ORDER BY name");
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
    },

    async createSupplier(input): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama supplier wajib diisi");
      const id = uid();
      await db.execute(
        "INSERT INTO Supplier (id, name, phone, address, isActive, createdAt) VALUES ($1, $2, $3, $4, 1, $5)",
        [id, name, input.phone?.trim() || null, input.address?.trim() || null, nowIso()],
      );
      return id;
    },

    async createPurchase(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang diterima");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah terima harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Harga beli tidak valid");
      }

      // HPP & stok terkini per varian (satuan dasar) + nama untuk snapshot.
      const variantIds = [...new Set(lines.map((l) => l.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await db.select<
        {
          id: string;
          productId: string;
          productName: string;
          variantName: string;
          costPrice: number;
          stock: number;
        }[]
      >(
        `SELECT v.id, v.productId, p.name AS productName, v.name AS variantName,
                v.costPrice, COALESCE(SUM(m.qty), 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN StockMovement m ON m.variantId = v.id
         WHERE v.id IN (${ph})
         GROUP BY v.id, v.productId, p.name, v.name, v.costPrice`,
        variantIds,
      );
      const info = new Map(rows.map((r) => [r.id, r]));
      // Keadaan berjalan per varian (rata-rata bergerak diterapkan berurutan).
      const running = new Map<string, { stock: number; cost: number; productId: string; name: string }>();
      for (const vid of variantIds) {
        const r = info.get(vid);
        if (!r) throw new Error("Varian tidak ditemukan");
        const name =
          r.variantName && r.variantName !== "Default"
            ? `${r.productName} – ${r.variantName}`
            : r.productName;
        running.set(vid, { stock: r.stock, cost: r.costPrice, productId: r.productId, name });
      }

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM Purchase WHERE at >= $1",
        [startOfDay],
      );
      const number = purchaseNumber(now, (cnt[0]?.c ?? 0) + 1);
      const purchaseId = uid();
      const userId = input.userId ?? null;

      let total = 0;
      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      for (const l of lines) {
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const costPerBase = Math.round(l.unitCost / factor);
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const run = running.get(l.variantId)!;
        const newStock = run.stock + baseQty;
        const newCost =
          newStock > 0
            ? Math.round((run.stock * run.cost + baseQty * costPerBase) / newStock)
            : run.cost;
        run.stock = newStock;
        run.cost = newCost;
        itemRows.push({
          id: uid(),
          purchaseId,
          productId: run.productId,
          variantId: l.variantId,
          name: run.name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          unitCost: l.unitCost,
          lineTotal,
          avgCostAfter: newCost,
        });
        movementRows.push({
          id: uid(),
          productId: run.productId,
          variantId: l.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          qty: baseQty,
          ref: number,
          at: iso,
          userId,
        });
      }
      const variantCosts = [...running.entries()].map(([variantId, r]) => ({
        variantId,
        costPrice: r.cost,
      }));

      await invoke("create_purchase_tx", {
        payload: {
          purchase: {
            id: purchaseId,
            number,
            supplierId: input.supplierId ?? null,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            at: iso,
            total,
            note: input.note ?? null,
            userId,
          },
          items: itemRows,
          movements: movementRows,
          variantCosts,
        },
      });

      return { id: purchaseId, number, total };
    },

    async listPurchases(limit = 100): Promise<PurchaseRow[]> {
      return db.select<PurchaseRow[]>(
        `SELECT pu.id, pu.number, pu.at, pu.total,
                s.name AS supplierName,
                (SELECT COUNT(*) FROM PurchaseItem pi WHERE pi.purchaseId = pu.id) AS itemCount
         FROM Purchase pu
         LEFT JOIN Supplier s ON s.id = pu.supplierId
         WHERE pu.status = 'COMPLETED'
         ORDER BY pu.at DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async purchasesTotal(fromISO: string, toISO: string): Promise<number> {
      const r = await db.select<{ total: number }[]>(
        "SELECT COALESCE(SUM(total), 0) AS total FROM Purchase WHERE at >= $1 AND at <= $2 AND status = 'COMPLETED'",
        [fromISO, toISO],
      );
      return r[0]?.total ?? 0;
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
        {
          productId: string;
          name: string;
          qty: number;
          price: number;
          cost: number;
          unitFactor: number;
          lineTotal: number;
        }[]
      >(
        `SELECT si.productId, si.name, si.qty, si.price, si.cost, si.unitFactor, si.lineTotal
         FROM SaleItem si JOIN Sale s ON s.id = si.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status = 'COMPLETED'`,
        [fromISO, toISO],
      );
      const pays = await db.select<{ method: PayMethod; amount: number }[]>(
        `SELECT p.method, p.amount FROM Payment p JOIN Sale s ON s.id = p.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status = 'COMPLETED'`,
        [fromISO, toISO],
      );
      // HPP sudah di-snapshot di SaleItem.cost → tak perlu query harga beli terkini.
      return buildSalesReport(fromISO, toISO, sales, items, pays);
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
        // Varian default per produk (fondasi P1) — dibuat sebelum barcode.
        const vid = uid();
        await db.execute(
          `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, createdAt)
           VALUES ($1, $2, 'Default', $3, $4, $5, $6, 1, $7)`,
          [vid, pid, p.sku, p.cost, p.sell, p.taxRate ?? 0, ts],
        );
        await db.execute(
          "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
          [uid(), p.barcode, pid, vid],
        );
        if (p.stock > 0) {
          await db.execute(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'OPNAME', $5, 'SEED-STOK-AWAL', $6)",
            [uid(), pid, vid, DEFAULT_WAREHOUSE_ID, p.stock, nowIso()],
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
