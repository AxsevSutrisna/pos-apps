// Repo SQLite nyata (dipakai saat berjalan di dalam Tauri). Mencerminkan perilaku
// mock, tapi data persisten di file pos.db. Skema dibuat oleh migrasi Rust
// (src-tauri/migrations/0001_init.sql) yang dijalankan tauri-plugin-sql saat load.
//
// Catatan: tidak memakai transaksi eksplisit (BEGIN/COMMIT) karena plugin memakai
// connection pool — multi-statement txn lintas-koneksi tak terjamin. Untuk satu
// toko/satu pengguna, operasi berurutan sudah memadai.

import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import {
  invoiceNumber,
  opnameNumber,
  purchaseNumber,
  purchaseOrderNumber,
  purchaseReturnNumber,
  transferNumber,
} from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { hashPin, verifyPin } from "@/services/pin";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  AdjustmentRow,
  Barcode,
  CashMovementRow,
  CashSession,
  CashSessionSummary,
  Category,
  Customer,
  CustomerGroup,
  CustomerRow,
  ExpenseRow,
  HeldSaleRow,
  PayMethod,
  ReceivablePaymentRow,
  ReceivableRow,
  Permission,
  PrinterConfig,
  PrintPrefs,
  ProductWithVariants,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseRow,
  ReceiptConfig,
  SaleDetail,
  SaleDetailItem,
  SaleListRow,
  SalesReport,
  StockBatchRow,
  StockLedgerRow,
  StockOpnameRow,
  StockTransferRow,
  StoreInfo,
  Supplier,
  User,
  VariantRow,
  Warehouse,
} from "@/domain/types";
import { mergePrintPrefs, mergeReceiptConfig } from "@/domain/types";
import type {
  AddCashMovementInput,
  CloseCashSessionInput,
  CreateProductFullInput,
  CreatePurchaseInput,
  CreateSaleInput,
  CreateSaleReturnInput,
  CreateTransferInput,
  HeldSaleData,
  HoldSaleInput,
  NewBatchInput,
  NewCustomerInput,
  NewExpenseInput,
  NewProductInput,
  OpenCashSessionInput,
  PayReceivableInput,
  UpdateCustomerInput,
  NewUserInput,
  NewVariantInput,
  Repo,
  RoleWithPermissions,
  SaleWithItems,
  SaveRoleInput,
  UpdateProductInput,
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
  minStock: number;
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
    minStock: r.minStock ?? 5,
    stock: r.stock,
    prices: [],
  };
}

// Derived table stok per varian (hindari subquery berkorelasi / N+1).
const VARIANT_STOCK_JOIN =
  "LEFT JOIN (SELECT variantId, SUM(qty) AS stock FROM StockMovement WHERE variantId IS NOT NULL GROUP BY variantId) st ON st.variantId = v.id";
// Barcode tunggal per varian (MIN agar deterministik bila >1).
const VARIANT_BC_JOIN =
  "LEFT JOIN (SELECT variantId, MIN(code) AS code FROM Barcode WHERE variantId IS NOT NULL GROUP BY variantId) bc ON bc.variantId = v.id";

// Kolom baku satu sesi kas (dengan nama pembuka & penutup).
const CASH_SESSION_SELECT =
  `SELECT cs.id, cs.openedAt, ou.name AS openedByName, cs.openingFloat,
          cs.closedAt, cu.name AS closedByName, cs.countedCash, cs.expectedCash,
          cs.status, cs.note
   FROM CashSession cs
   LEFT JOIN User ou ON ou.id = cs.openedBy
   LEFT JOIN User cu ON cu.id = cs.closedBy`;

// Rekap satu sesi kas: tunai, kas masuk/keluar, perkiraan laci & selisih.
// Rentang = [openedAt, closedAt || sekarang]. Expected pakai snapshot bila sudah
// ditutup, atau hitung langsung bila masih OPEN.
async function buildCashSummary(
  db: Database,
  session: CashSession,
): Promise<CashSessionSummary> {
  const open = session.openedAt;
  const close = session.closedAt ?? new Date().toISOString();

  const byMethod = await db.select<{ method: PayMethod; amount: number; count: number }[]>(
    `SELECT p.method, COALESCE(SUM(p.amount), 0) AS amount, COUNT(*) AS count
     FROM Payment p JOIN Sale s ON s.id = p.saleId
     WHERE s.status IN ('COMPLETED', 'RETURNED') AND p.at >= $1 AND p.at <= $2
     GROUP BY p.method`,
    [open, close],
  );
  const cashSales = byMethod.find((m) => m.method === "CASH")?.amount ?? 0;

  const mv = await db.select<{ type: string; amount: number }[]>(
    "SELECT type, amount FROM CashMovement WHERE sessionId = $1",
    [session.id],
  );
  const cashIn = mv.filter((m) => m.type === "CASH_IN").reduce((s, m) => s + m.amount, 0);
  const cashOut = mv.filter((m) => m.type === "CASH_OUT").reduce((s, m) => s + m.amount, 0);

  const cnt = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM Sale WHERE status = 'COMPLETED' AND at >= $1 AND at <= $2",
    [open, close],
  );
  const salesCount = cnt[0]?.c ?? 0;

  const movements = await db.select<CashMovementRow[]>(
    `SELECT cm.id, cm.at, cm.type, cm.amount, cm.note, u.name AS userName
     FROM CashMovement cm LEFT JOIN User u ON u.id = cm.userId
     WHERE cm.sessionId = $1 ORDER BY cm.at DESC`,
    [session.id],
  );

  const liveExpected = session.openingFloat + cashSales + cashIn - cashOut;
  const expectedCash = session.expectedCash ?? liveExpected;
  const variance = session.countedCash == null ? null : session.countedCash - expectedCash;

  return { session, cashSales, cashIn, cashOut, expectedCash, variance, salesCount, byMethod, movements };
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
    roleName: u.roleName ?? "–",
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
      const minStock = Math.max(0, Math.round(input.minStock ?? 5));
      await db.execute(
        `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, minStock, createdAt)
         VALUES ($1, $2, 'Default', $3, $4, $5, $6, 1, $7, $8)`,
        [variantId, id, sku, Math.round(input.costPrice), Math.round(input.sellPrice), 0, minStock, ts],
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

    async createProductWithVariants(input: CreateProductFullInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      const specs = input.variants ?? [];
      if (specs.length === 0) throw new Error("Produk harus punya minimal 1 varian");

      // Validasi: nama varian unik, harga ≥ 0, SKU/barcode unik (dalam batch & DB).
      const seenName = new Set<string>();
      const seenSku = new Set<string>();
      const seenBc = new Set<string>();
      for (const s of specs) {
        const vn = (s.name ?? "").trim() || "Default";
        if (s.costPrice < 0 || s.sellPrice < 0) throw new Error("Harga tidak boleh negatif");
        const nk = vn.toLowerCase();
        if (seenName.has(nk)) throw new Error(`Nama varian "${vn}" duplikat`);
        seenName.add(nk);
        const sku = s.sku?.trim();
        if (sku) {
          if (seenSku.has(sku.toLowerCase())) throw new Error(`SKU "${sku}" duplikat di daftar`);
          seenSku.add(sku.toLowerCase());
          const d = await db.select<{ id: string }[]>(
            "SELECT id FROM ProductVariant WHERE sku = $1",
            [sku],
          );
          if (d[0]) throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        }
        const bc = s.barcode?.trim();
        if (bc) {
          if (seenBc.has(bc.toLowerCase())) throw new Error(`Barcode "${bc}" duplikat di daftar`);
          seenBc.add(bc.toLowerCase());
          const d = await db.select<{ id: string }[]>("SELECT id FROM Barcode WHERE code = $1", [bc]);
          if (d[0]) throw new Error(`Barcode "${bc}" sudah dipakai`);
        }
      }

      // Kategori (upsert by name).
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
          await db.execute("INSERT INTO Category (id, name, createdAt) VALUES ($1, $2, $3)", [
            categoryId,
            catName,
            nowIso(),
          ]);
        }
      }

      const id = uid();
      const ts = nowIso();
      const baseUnit = input.unit?.trim() || "pcs";
      const first = specs[0];
      await db.execute(
        `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, 0, 1, $7, $7)`,
        [id, name, categoryId, baseUnit, Math.round(first.costPrice), Math.round(first.sellPrice), ts],
      );
      await db.execute(
        `INSERT INTO ProductUnit (id, productId, name, factor, isBase, isActive, createdAt)
         VALUES ($1, $2, $3, 1, 1, 1, $4)`,
        [uid(), id, baseUnit, ts],
      );
      for (const s of specs) {
        const vn = (s.name ?? "").trim() || "Default";
        const sku = s.sku?.trim() || null;
        const bc = s.barcode?.trim() || null;
        const minStock = Math.max(0, Math.round(s.minStock ?? 5));
        const variantId = uid();
        await db.execute(
          `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, minStock, createdAt)
           VALUES ($1, $2, $3, $4, $5, $6, 0, 1, $7, $8)`,
          [variantId, id, vn, sku, Math.round(s.costPrice), Math.round(s.sellPrice), minStock, ts],
        );
        if (bc)
          await db.execute(
            "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
            [uid(), bc, id, variantId],
          );
        const opening = Math.round(s.openingStock ?? 0);
        if (opening > 0)
          await db.execute(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'OPNAME', $5, 'STOK-AWAL', $6)",
            [uid(), id, variantId, DEFAULT_WAREHOUSE_ID, opening, nowIso()],
          );
      }
      return id;
    },

    async updateProduct(input: UpdateProductInput): Promise<void> {
      const rows = await db.select<{ id: string }[]>(
        "SELECT id FROM Product WHERE id = $1",
        [input.id],
      );
      if (!rows[0]) throw new Error("Produk tidak ditemukan");
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw new Error("Nama produk wajib diisi");
        await db.execute("UPDATE Product SET name = $1 WHERE id = $2", [name, input.id]);
      }
      if (input.categoryId !== undefined)
        await db.execute("UPDATE Product SET categoryId = $1 WHERE id = $2", [
          input.categoryId,
          input.id,
        ]);
      if (input.isActive !== undefined)
        await db.execute("UPDATE Product SET isActive = $1 WHERE id = $2", [
          input.isActive ? 1 : 0,
          input.id,
        ]);
      if (input.unit !== undefined) {
        const unit = input.unit.trim() || "pcs";
        await db.execute("UPDATE Product SET unit = $1 WHERE id = $2", [unit, input.id]);
        // Nama satuan dasar ikut (stok tetap tersimpan dalam satuan dasar ini).
        await db.execute(
          "UPDATE ProductUnit SET name = $1 WHERE productId = $2 AND isBase = 1",
          [unit, input.id],
        );
      }
      await db.execute("UPDATE Product SET updatedAt = $1 WHERE id = $2", [nowIso(), input.id]);
    },

    async listCategories(): Promise<Category[]> {
      return db.select<Category[]>("SELECT id, name FROM Category ORDER BY name");
    },

    async createCategory(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      const ex = await db.select<{ id: string }[]>(
        "SELECT id FROM Category WHERE lower(name) = lower($1)",
        [n],
      );
      if (ex[0]) return ex[0].id; // idempoten (nama unik)
      const id = uid();
      await db.execute("INSERT INTO Category (id, name, createdAt) VALUES ($1, $2, $3)", [
        id,
        n,
        nowIso(),
      ]);
      return id;
    },

    async updateCategory(id: string, name: string): Promise<void> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Category WHERE lower(name) = lower($1) AND id != $2",
        [n, id],
      );
      if (dup[0]) throw new Error(`Kategori "${n}" sudah ada`);
      await db.execute("UPDATE Category SET name = $1 WHERE id = $2", [n, id]);
    },

    async deleteCategory(id: string): Promise<void> {
      // Lepas kaitan produk (set NULL) agar tak melanggar FK, lalu hapus kategori.
      await db.execute("UPDATE Product SET categoryId = NULL WHERE categoryId = $1", [id]);
      await db.execute("DELETE FROM Category WHERE id = $1", [id]);
    },

    async listCatalog(): Promise<ProductWithVariants[]> {
      const rows = await db.select<
        (VariantDbRow & { productActive: number; categoryId: string | null })[]
      >(
        `SELECT v.id AS variantId, v.productId, p.name AS productName, v.name AS variantName,
                v.sku, v.costPrice, v.sellPrice, v.taxRate, v.isActive, v.minStock,
                p.isActive AS productActive, p.unit, p.categoryId AS categoryId, c.name AS categoryName,
                bc.code AS barcode, COALESCE(st.stock, 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_BC_JOIN}
         ${VARIANT_STOCK_JOIN}
         WHERE v.isArchived = 0
         ORDER BY p.name, v.name`,
      );
      const byProduct = new Map<string, ProductWithVariants>();
      const variantById = new Map<string, VariantRow>();
      for (const r of rows) {
        let prod = byProduct.get(r.productId);
        if (!prod) {
          prod = {
            id: r.productId,
            name: r.productName,
            categoryId: r.categoryId,
            categoryName: r.categoryName,
            unit: r.unit,
            isActive: !!r.productActive,
            variants: [],
            units: [],
          };
          byProduct.set(r.productId, prod);
        }
        const vr = toVariantRow(r);
        prod.variants.push(vr);
        variantById.set(vr.id, vr);
      }
      // Override harga grosir/reseller per varian.
      const priceRows = await db.select<
        { variantId: string; groupId: string; unitName: string; minQty: number; price: number }[]
      >("SELECT variantId, groupId, unitName, minQty, price FROM VariantPrice");
      for (const pr of priceRows) {
        variantById.get(pr.variantId)?.prices.push({
          groupId: pr.groupId,
          unitName: pr.unitName,
          minQty: pr.minQty,
          price: pr.price,
        });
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
                v.costPrice, v.sellPrice, v.taxRate, v.isActive, v.minStock,
                COALESCE(st.stock, 0) AS stock
         FROM Barcode b
         JOIN ProductVariant v ON v.id = b.variantId
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_STOCK_JOIN}
         WHERE b.code = $1 AND v.isActive = 1 AND v.isArchived = 0 AND p.isActive = 1
         LIMIT 1`,
        [code],
      );
      if (byBc[0]) return toVariantRow(byBc[0]);
      // 2) Fallback: SKU persis atau nama produk/varian mengandung teks.
      const other = await db.select<VariantDbRow[]>(
        `SELECT v.id AS variantId, v.productId, p.name AS productName, v.name AS variantName,
                v.sku, bc.code AS barcode, p.unit, c.name AS categoryName,
                v.costPrice, v.sellPrice, v.taxRate, v.isActive, v.minStock,
                COALESCE(st.stock, 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         ${VARIANT_BC_JOIN}
         ${VARIANT_STOCK_JOIN}
         WHERE v.isActive = 1 AND v.isArchived = 0 AND p.isActive = 1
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
      const minStock = Math.max(0, Math.round(input.minStock ?? 5));
      await db.execute(
        `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, minStock, createdAt)
         VALUES ($1, $2, $3, $4, $5, $6, 0, 1, $7, $8)`,
        [id, productId, name, sku, Math.round(input.costPrice), Math.round(input.sellPrice), minStock, ts],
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
      if (input.minStock !== undefined)
        await db.execute("UPDATE ProductVariant SET minStock = $1 WHERE id = $2", [
          Math.max(0, Math.round(input.minStock)),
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
        "SELECT productId FROM ProductVariant WHERE id = $1 AND isArchived = 0",
        [id],
      );
      if (!rows[0]) throw new Error("Varian tidak ditemukan");
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM ProductVariant WHERE productId = $1 AND isArchived = 0",
        [rows[0].productId],
      );
      if ((cnt[0]?.c ?? 0) <= 1)
        throw new Error("Produk harus punya minimal 1 varian aktif");
      // Riwayat dipakai (terjual / ada pergerakan stok) → arsipkan (soft-delete)
      // agar ledger & laporan tetap utuh; bila belum tersentuh → hapus bersih.
      const used = await db.select<{ x: number }[]>(
        `SELECT 1 AS x FROM SaleItem WHERE variantId = $1
         UNION ALL SELECT 1 FROM StockMovement WHERE variantId = $1 LIMIT 1`,
        [id],
      );
      await db.execute("DELETE FROM Barcode WHERE variantId = $1", [id]); // bebaskan barcode
      if (used[0]) {
        await db.execute(
          "UPDATE ProductVariant SET isArchived = 1, isActive = 0 WHERE id = $1",
          [id],
        );
      } else {
        await db.execute("DELETE FROM StockMovement WHERE variantId = $1", [id]);
        await db.execute("DELETE FROM ProductVariant WHERE id = $1", [id]);
      }
    },

    async listVariantBarcodes(variantId: string): Promise<Barcode[]> {
      return db.select<Barcode[]>(
        "SELECT id, code, productId, variantId FROM Barcode WHERE variantId = $1 ORDER BY code",
        [variantId],
      );
    },

    async addVariantBarcode(variantId: string, code: string): Promise<string> {
      const c = code.trim();
      if (!c) throw new Error("Barcode wajib diisi");
      const v = await db.select<{ productId: string }[]>(
        "SELECT productId FROM ProductVariant WHERE id = $1",
        [variantId],
      );
      if (!v[0]) throw new Error("Varian tidak ditemukan");
      const dup = await db.select<{ id: string }[]>("SELECT id FROM Barcode WHERE code = $1", [c]);
      if (dup[0]) throw new Error(`Barcode "${c}" sudah dipakai`);
      const id = uid();
      await db.execute("INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)", [
        id,
        c,
        v[0].productId,
        variantId,
      ]);
      return id;
    },

    async removeVariantBarcode(id: string): Promise<void> {
      await db.execute("DELETE FROM Barcode WHERE id = $1", [id]);
    },

    async adjustVariantStock(variantId, delta, note, reason): Promise<void> {
      const d = Math.round(delta);
      if (!Number.isFinite(d) || d === 0)
        throw new Error("Jumlah penyesuaian tidak boleh nol");
      const rows = await db.select<{ productId: string }[]>(
        "SELECT productId FROM ProductVariant WHERE id = $1",
        [variantId],
      );
      if (!rows[0]) throw new Error("Varian tidak ditemukan");
      const rsn = reason?.trim() || null;
      const ref = note?.trim() || rsn || "Penyesuaian manual";
      await db.execute(
        "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, reason, at) VALUES ($1, $2, $3, $4, 'ADJUSTMENT', $5, $6, $7, $8)",
        [uid(), rows[0].productId, variantId, DEFAULT_WAREHOUSE_ID, d, ref, rsn, nowIso()],
      );
    },

    async listAdjustments(limit = 500): Promise<AdjustmentRow[]> {
      return db.select<AdjustmentRow[]>(
        `SELECT m.id, m.at, m.reason, m.qty,
                p.name AS productName, p.unit AS unit,
                COALESCE(v.name, '–') AS variantName,
                COALESCE(v.costPrice, 0) AS costPrice
         FROM StockMovement m
         JOIN Product p ON p.id = m.productId
         LEFT JOIN ProductVariant v ON v.id = m.variantId
         WHERE m.type = 'ADJUSTMENT'
         ORDER BY m.at DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async listStockLedger(limit = 200): Promise<StockLedgerRow[]> {
      return db.select<StockLedgerRow[]>(
        `SELECT m.id, m.at, m.type, m.qty, m.ref,
                p.name AS productName,
                COALESCE(v.name, '–') AS variantName,
                p.unit AS unitName,
                w.name AS warehouseName,
                u.name AS userName
         FROM StockMovement m
         JOIN Product p ON p.id = m.productId
         LEFT JOIN ProductVariant v ON v.id = m.variantId
         LEFT JOIN Warehouse w ON w.id = m.warehouseId
         LEFT JOIN User u ON u.id = m.userId
         ORDER BY m.at DESC, m.rowid DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async listProductLedger(productId: string, limit = 100): Promise<StockLedgerRow[]> {
      return db.select<StockLedgerRow[]>(
        `SELECT m.id, m.at, m.type, m.qty, m.ref,
                p.name AS productName,
                COALESCE(v.name, '–') AS variantName,
                p.unit AS unitName,
                w.name AS warehouseName,
                u.name AS userName
         FROM StockMovement m
         JOIN Product p ON p.id = m.productId
         LEFT JOIN ProductVariant v ON v.id = m.variantId
         LEFT JOIN Warehouse w ON w.id = m.warehouseId
         LEFT JOIN User u ON u.id = m.userId
         WHERE m.productId = $1
         ORDER BY m.at DESC, m.rowid DESC
         LIMIT $2`,
        [productId, Math.max(1, Math.round(limit))],
      );
    },

    async listWarehouses(): Promise<Warehouse[]> {
      const rows = await db.select<
        { id: string; name: string; isDefault: number; isActive: number }[]
      >("SELECT id, name, isDefault, isActive FROM Warehouse WHERE isActive = 1 ORDER BY isDefault DESC, name");
      return rows.map((r) => ({ ...r, isDefault: !!r.isDefault, isActive: !!r.isActive }));
    },

    async createWarehouse(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama gudang wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Warehouse WHERE lower(name) = lower($1)",
        [n],
      );
      if (dup[0]) throw new Error(`Gudang "${n}" sudah ada`);
      const id = uid();
      await db.execute(
        "INSERT INTO Warehouse (id, name, isDefault, isActive, createdAt) VALUES ($1, $2, 0, 1, $3)",
        [id, n, nowIso()],
      );
      return id;
    },

    async stockByWarehouse(warehouseId: string): Promise<{ variantId: string; stock: number }[]> {
      return db.select<{ variantId: string; stock: number }[]>(
        `SELECT variantId, COALESCE(SUM(qty), 0) AS stock
         FROM StockMovement WHERE warehouseId = $1 AND variantId IS NOT NULL
         GROUP BY variantId`,
        [warehouseId],
      );
    },

    async createTransfer(input: CreateTransferInput): Promise<{ id: string; number: string }> {
      const { fromWarehouseId, toWarehouseId } = input;
      if (!fromWarehouseId || !toWarehouseId)
        throw new Error("Pilih gudang asal & tujuan");
      if (fromWarehouseId === toWarehouseId)
        throw new Error("Gudang asal & tujuan harus berbeda");
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang dipindah");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah pindah harus lebih dari 0");
      }

      const variantIds = [...new Set(lines.map((l) => l.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await db.select<
        { id: string; productId: string; productName: string; variantName: string }[]
      >(
        `SELECT v.id, v.productId, p.name AS productName, v.name AS variantName
         FROM ProductVariant v JOIN Product p ON p.id = v.productId
         WHERE v.id IN (${ph})`,
        variantIds,
      );
      const info = new Map(rows.map((r) => [r.id, r]));
      // Saldo gudang asal per varian (satuan dasar).
      const srcRows = await db.select<{ variantId: string; stock: number }[]>(
        `SELECT variantId, COALESCE(SUM(qty), 0) AS stock
         FROM StockMovement
         WHERE warehouseId = $1 AND variantId IN (${variantIds.map((_, i) => `$${i + 2}`).join(", ")})
         GROUP BY variantId`,
        [fromWarehouseId, ...variantIds],
      );
      const srcStock = new Map(srcRows.map((r) => [r.variantId, r.stock]));

      // Validasi: total pindah per varian ≤ saldo gudang asal.
      const need = new Map<string, number>();
      for (const l of lines)
        need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.qty * (l.unitFactor || 1));
      const shortages: string[] = [];
      for (const [vid, q] of need) {
        const have = srcStock.get(vid) ?? 0;
        if (q > have) {
          const r = info.get(vid);
          shortages.push(`${r?.productName ?? vid} (pindah ${q}, tersedia ${have})`);
        }
      }
      if (shortages.length)
        throw new Error(`Stok gudang asal tidak cukup: ${shortages.join("; ")}`);

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM StockTransfer WHERE at >= $1",
        [startOfDay],
      );
      const number = transferNumber(now, (cnt[0]?.c ?? 0) + 1);
      const transferId = uid();
      const userId = input.userId ?? null;

      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      for (const l of lines) {
        const r = info.get(l.variantId);
        if (!r) throw new Error("Varian tidak ditemukan");
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const name =
          r.variantName && r.variantName !== "Default"
            ? `${r.productName} – ${r.variantName}`
            : r.productName;
        itemRows.push({
          id: uid(),
          transferId,
          productId: r.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          baseQty,
        });
        movementRows.push({
          id: uid(),
          productId: r.productId,
          variantId: l.variantId,
          warehouseId: fromWarehouseId,
          qty: -baseQty,
          ref: number,
          at: iso,
          userId,
        });
        movementRows.push({
          id: uid(),
          productId: r.productId,
          variantId: l.variantId,
          warehouseId: toWarehouseId,
          qty: baseQty,
          ref: number,
          at: iso,
          userId,
        });
      }

      await invoke("create_transfer_tx", {
        payload: {
          transfer: {
            id: transferId,
            number,
            fromWarehouseId,
            toWarehouseId,
            at: iso,
            note: input.note ?? null,
            userId,
          },
          items: itemRows,
          movements: movementRows,
        },
      });
      return { id: transferId, number };
    },

    async listTransfers(limit = 100): Promise<StockTransferRow[]> {
      return db.select<StockTransferRow[]>(
        `SELECT t.id, t.number, t.at, t.note,
                wf.name AS fromName, wt.name AS toName,
                (SELECT COUNT(*) FROM StockTransferItem i WHERE i.transferId = t.id) AS itemCount
         FROM StockTransfer t
         LEFT JOIN Warehouse wf ON wf.id = t.fromWarehouseId
         LEFT JOIN Warehouse wt ON wt.id = t.toWarehouseId
         ORDER BY t.at DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async postOpname(input): Promise<{ id: string; number: string; changed: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang dihitung");
      for (const l of lines) {
        if (!Number.isFinite(l.countedQty) || l.countedQty < 0)
          throw new Error("Jumlah hitung tidak valid");
      }
      const variantIds = [...new Set(lines.map((l) => l.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await db.select<
        {
          id: string;
          productId: string;
          productName: string;
          variantName: string;
          unit: string;
          stock: number;
        }[]
      >(
        `SELECT v.id, v.productId, p.name AS productName, v.name AS variantName, p.unit,
                COALESCE(SUM(m.qty), 0) AS stock
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN StockMovement m ON m.variantId = v.id
         WHERE v.id IN (${ph})
         GROUP BY v.id, v.productId, p.name, v.name, p.unit`,
        variantIds,
      );
      const info = new Map(rows.map((r) => [r.id, r]));

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM StockOpname WHERE at >= $1",
        [startOfDay],
      );
      const number = opnameNumber(now, (cnt[0]?.c ?? 0) + 1);
      const opnameId = uid();
      const userId = input.userId ?? null;

      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      for (const l of lines) {
        const r = info.get(l.variantId);
        if (!r) throw new Error("Varian tidak ditemukan");
        const counted = Math.round(l.countedQty);
        const systemQty = r.stock;
        const diff = counted - systemQty;
        const name =
          r.variantName && r.variantName !== "Default"
            ? `${r.productName} – ${r.variantName}`
            : r.productName;
        itemRows.push({
          id: uid(),
          opnameId,
          productId: r.productId,
          variantId: l.variantId,
          name,
          unitName: r.unit,
          systemQty,
          countedQty: counted,
          diff,
        });
        if (diff !== 0) {
          movementRows.push({
            id: uid(),
            productId: r.productId,
            variantId: l.variantId,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            qty: diff,
            ref: number,
            at: iso,
            userId,
          });
        }
      }

      await invoke("post_opname_tx", {
        payload: {
          opname: {
            id: opnameId,
            number,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            at: iso,
            note: input.note ?? null,
            userId,
          },
          items: itemRows,
          movements: movementRows,
        },
      });
      return { id: opnameId, number, changed: movementRows.length };
    },

    async listOpnames(limit = 100): Promise<StockOpnameRow[]> {
      return db.select<StockOpnameRow[]>(
        `SELECT o.id, o.number, o.at, o.note,
                (SELECT COUNT(*) FROM StockOpnameItem i WHERE i.opnameId = o.id) AS itemCount,
                (SELECT COUNT(*) FROM StockOpnameItem i WHERE i.opnameId = o.id AND i.diff <> 0) AS changed,
                (SELECT COALESCE(SUM(diff), 0) FROM StockOpnameItem i WHERE i.opnameId = o.id) AS netDiff
         FROM StockOpname o
         ORDER BY o.at DESC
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

    async listCustomerGroups(): Promise<CustomerGroup[]> {
      const rows = await db.select<
        { id: string; name: string; isDefault: number; isActive: number }[]
      >("SELECT id, name, isDefault, isActive FROM CustomerGroup WHERE isActive = 1 ORDER BY isDefault DESC, name");
      return rows.map((r) => ({ ...r, isDefault: !!r.isDefault, isActive: !!r.isActive }));
    },

    async createCustomerGroup(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama grup wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM CustomerGroup WHERE lower(name) = lower($1)",
        [n],
      );
      if (dup[0]) throw new Error(`Grup "${n}" sudah ada`);
      const id = uid();
      await db.execute(
        "INSERT INTO CustomerGroup (id, name, isDefault, isActive, createdAt) VALUES ($1, $2, 0, 1, $3)",
        [id, n, nowIso()],
      );
      return id;
    },

    async setVariantPrices(variantId, prices): Promise<void> {
      const v = await db.select<{ id: string }[]>(
        "SELECT id FROM ProductVariant WHERE id = $1",
        [variantId],
      );
      if (!v[0]) throw new Error("Varian tidak ditemukan");
      // Ganti seluruh override varian ini (editor mengirim set lengkap).
      await db.execute("DELETE FROM VariantPrice WHERE variantId = $1", [variantId]);
      for (const p of prices) {
        const price = Math.round(p.price);
        if (!Number.isFinite(price) || price < 0) continue;
        const minQty = Math.max(1, Math.round(p.minQty || 1));
        await db.execute(
          "INSERT INTO VariantPrice (id, variantId, groupId, unitName, minQty, price, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7)",
          [uid(), variantId, p.groupId, p.unitName, minQty, price, nowIso()],
        );
      }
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
      const customerId = input.customerId ?? null;
      const creditAmount = Math.max(0, totals.total - paid);
      if (creditAmount > 0 && !customerId)
        throw new Error(
          "Pembayaran kurang dari total. Pilih pelanggan untuk mencatat sisanya sebagai piutang.",
        );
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
        type: string;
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
          type: "SALE",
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

      const receivable =
        creditAmount > 0
          ? { id: uid(), customerId, saleId, amount: creditAmount, createdAt: iso, note: null }
          : null;

      await invoke("create_sale_tx", {
        payload: {
          sale: {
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
            refSaleId: null,
            customerId,
          },
          items: itemRows,
          movements: movementRows,
          payments: paymentRows,
          receivable,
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

    // ---- Tahan transaksi (open bill) ----
    async holdSale(input: HoldSaleInput): Promise<string> {
      if (!input.items.length) throw new Error("Keranjang kosong");
      const totals = calcTotals(input.items);
      const id = uid();
      const itemCount = input.items.reduce((s, l) => s + l.qty, 0);
      const data = JSON.stringify({
        lines: input.items,
        groupId: input.groupId,
        note: input.note ?? null,
      });
      await db.execute(
        "INSERT INTO HeldSale (id, label, at, cashierId, itemCount, total, data) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [id, input.label?.trim() || null, nowIso(), input.cashierId ?? null, itemCount, totals.total, data],
      );
      return id;
    },

    async listHeldSales(): Promise<HeldSaleRow[]> {
      return db.select<HeldSaleRow[]>(
        "SELECT id, label, at, itemCount, total FROM HeldSale ORDER BY at DESC",
      );
    },

    async getHeldSale(id: string): Promise<HeldSaleData | null> {
      const rows = await db.select<{ data: string }[]>(
        "SELECT data FROM HeldSale WHERE id = $1",
        [id],
      );
      if (!rows[0]) return null;
      const parsed = JSON.parse(rows[0].data) as Partial<HeldSaleData>;
      return {
        groupId: parsed.groupId ?? "",
        note: parsed.note ?? null,
        lines: (parsed.lines ?? []) as CartLine[],
      };
    },

    async deleteHeldSale(id: string): Promise<void> {
      await db.execute("DELETE FROM HeldSale WHERE id = $1", [id]);
    },

    // ---- Riwayat & koreksi penjualan ----
    async listSales(opts): Promise<SaleListRow[]> {
      const args: (string | number)[] = [];
      const where: string[] = [];
      if (opts?.fromISO) {
        args.push(opts.fromISO);
        where.push(`s.at >= $${args.length}`);
      }
      if (opts?.toISO) {
        args.push(opts.toISO);
        where.push(`s.at <= $${args.length}`);
      }
      if (opts?.customerId) {
        args.push(opts.customerId);
        where.push(`s.customerId = $${args.length}`);
      }
      args.push(opts?.limit ?? 100);
      const limitPh = `$${args.length}`;
      const sql =
        `SELECT s.id, s.number, s.at, s.status, s.total, s.refSaleId, u.name AS cashierName
         FROM Sale s LEFT JOIN User u ON u.id = s.cashierId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY s.at DESC LIMIT ${limitPh}`;
      return db.select<SaleListRow[]>(sql, args);
    },

    async getSaleDetail(id: string): Promise<SaleDetail | null> {
      const rows = await db.select<
        (Omit<SaleDetail, "items" | "payments" | "refNumber"> & { refNumber: string | null })[]
      >(
        `SELECT s.id, s.number, s.at, s.cashierId, u.name AS cashierName,
                cu.name AS customerName, s.status,
                s.subtotal, s.discount, s.tax, s.total, s.paid, s.change, s.note,
                s.refSaleId, o.number AS refNumber
         FROM Sale s
         LEFT JOIN User u ON u.id = s.cashierId
         LEFT JOIN Customer cu ON cu.id = s.customerId
         LEFT JOIN Sale o ON o.id = s.refSaleId
         WHERE s.id = $1`,
        [id],
      );
      const head = rows[0];
      if (!head) return null;

      const itemRows = await db.select<Omit<SaleDetailItem, "returnedQty">[]>(
        `SELECT id, productId, variantId, name, qty, price, cost, unitName, unitFactor, discount, lineTotal
         FROM SaleItem WHERE saleId = $1`,
        [id],
      );
      // Qty yang sudah diretur sebelumnya (per varian + satuan) dari nota retur.
      const retRows = await db.select<{ variantId: string; unitName: string; qty: number }[]>(
        `SELECT si.variantId, si.unitName, si.qty
         FROM SaleItem si JOIN Sale s ON s.id = si.saleId
         WHERE s.refSaleId = $1 AND s.status = 'RETURNED'`,
        [id],
      );
      const returnedBy = new Map<string, number>();
      for (const r of retRows) {
        const k = `${r.variantId}|${r.unitName}`;
        returnedBy.set(k, (returnedBy.get(k) ?? 0) - r.qty); // qty retur negatif → akumulasi positif
      }
      const items: SaleDetailItem[] = itemRows.map((it) => ({
        ...it,
        returnedQty: returnedBy.get(`${it.variantId}|${it.unitName}`) ?? 0,
      }));

      const payments = await db.select<{ method: PayMethod; amount: number }[]>(
        "SELECT method, amount FROM Payment WHERE saleId = $1",
        [id],
      );

      return { ...head, items, payments };
    },

    async voidSale(id: string, reason?: string): Promise<void> {
      const rows = await db.select<{ status: string; number: string }[]>(
        "SELECT status, number FROM Sale WHERE id = $1",
        [id],
      );
      const head = rows[0];
      if (!head) throw new Error("Transaksi tidak ditemukan");
      if (head.status !== "COMPLETED")
        throw new Error("Hanya transaksi selesai yang dapat divoid");
      const rc = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM Sale WHERE refSaleId = $1 AND status = 'RETURNED'",
        [id],
      );
      if ((rc[0]?.c ?? 0) > 0)
        throw new Error("Transaksi sudah memiliki retur; tidak dapat divoid");

      const items = await db.select<
        { productId: string; variantId: string; qty: number; unitFactor: number }[]
      >(
        "SELECT productId, variantId, qty, unitFactor FROM SaleItem WHERE saleId = $1",
        [id],
      );
      const iso = nowIso();
      const movements = items.map((it) => ({
        id: uid(),
        productId: it.productId,
        variantId: it.variantId,
        warehouseId: DEFAULT_WAREHOUSE_ID,
        type: "RETURN",
        qty: it.qty * (it.unitFactor || 1), // kembalikan stok (satuan dasar)
        ref: head.number,
        at: iso,
        userId: null,
      }));
      await invoke("void_sale_tx", {
        payload: {
          saleId: id,
          note: reason ? `VOID: ${reason}` : "VOID",
          movements,
        },
      });
    },

    async createSaleReturn(input: CreateSaleReturnInput) {
      if (!input.items.length) throw new Error("Pilih minimal satu item untuk diretur");
      const orig = await db.select<{ id: string; status: string; number: string }[]>(
        "SELECT id, status, number FROM Sale WHERE id = $1",
        [input.originalSaleId],
      );
      const head = orig[0];
      if (!head) throw new Error("Nota asal tidak ditemukan");
      if (head.status !== "COMPLETED")
        throw new Error("Hanya transaksi selesai yang dapat diretur");

      // Item asli (sumber kebenaran harga/HPP) + qty yang sudah diretur.
      const origItems = await db.select<
        {
          id: string;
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
        }[]
      >(
        `SELECT id, productId, variantId, name, qty, price, cost, unitName, unitFactor, discount, lineTotal
         FROM SaleItem WHERE saleId = $1`,
        [input.originalSaleId],
      );
      const origMap = new Map(origItems.map((o) => [o.id, o]));
      const retRows = await db.select<{ variantId: string; unitName: string; qty: number }[]>(
        `SELECT si.variantId, si.unitName, si.qty
         FROM SaleItem si JOIN Sale s ON s.id = si.saleId
         WHERE s.refSaleId = $1 AND s.status = 'RETURNED'`,
        [input.originalSaleId],
      );
      const returnedBy = new Map<string, number>();
      for (const r of retRows) {
        const k = `${r.variantId}|${r.unitName}`;
        returnedBy.set(k, (returnedBy.get(k) ?? 0) - r.qty);
      }

      const now = new Date();
      const iso = now.toISOString();
      const returnSaleId = uid();
      const cashierId = input.cashierId ?? null;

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
        type: string;
        qty: number;
        ref: string;
        at: string;
        userId: string | null;
      }[] = [];
      let subtotal = 0;
      let discountSum = 0;
      let refund = 0;

      for (const line of input.items) {
        const oi = origMap.get(line.saleItemId);
        if (!oi) throw new Error("Item retur tidak ada pada nota asal");
        if (!Number.isFinite(line.qty) || line.qty <= 0)
          throw new Error(`Qty retur tidak valid untuk "${oi.name}"`);
        const already = returnedBy.get(`${oi.variantId}|${oi.unitName}`) ?? 0;
        const avail = oi.qty - already;
        if (line.qty > avail)
          throw new Error(
            `Qty retur "${oi.name}" melebihi yang tersedia (sisa ${avail})`,
          );
        const unitNet = Math.round(oi.lineTotal / oi.qty); // net per satuan (setelah diskon baris)
        const retNet = unitNet * line.qty;
        const gross = oi.price * line.qty;
        const discPortion = Math.max(0, gross - retNet);

        itemRows.push({
          id: uid(),
          saleId: returnSaleId,
          productId: oi.productId,
          variantId: oi.variantId,
          name: oi.name,
          qty: -line.qty,
          price: oi.price,
          cost: oi.cost,
          unitName: oi.unitName,
          unitFactor: oi.unitFactor,
          discount: -discPortion,
          lineTotal: -retNet,
        });
        movementRows.push({
          id: uid(),
          productId: oi.productId,
          variantId: oi.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "RETURN",
          qty: line.qty * (oi.unitFactor || 1), // stok kembali (satuan dasar)
          ref: head.number,
          at: iso,
          userId: cashierId,
        });
        subtotal += gross;
        discountSum += discPortion;
        refund += retNet;
      }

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

      await invoke("create_sale_tx", {
        payload: {
          sale: {
            id: returnSaleId,
            number,
            at: iso,
            cashierId,
            status: "RETURNED",
            subtotal: -subtotal,
            discount: -discountSum,
            tax: 0,
            total: -refund,
            paid: -refund,
            change: 0,
            note: input.reason ? `Retur: ${input.reason}` : `Retur dari ${head.number}`,
            refSaleId: input.originalSaleId,
            customerId: null,
          },
          items: itemRows,
          movements: movementRows,
          payments: [
            { id: uid(), saleId: returnSaleId, method: input.method, amount: -refund, at: iso },
          ],
        },
      });

      return { id: returnSaleId, number, total: -refund };
    },

    // ---- Shift / sesi kas ----
    async openCashSession(input: OpenCashSessionInput): Promise<string> {
      const active = await db.select<{ id: string }[]>(
        "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
      );
      if (active[0])
        throw new Error("Masih ada shift terbuka. Tutup dulu sebelum membuka yang baru.");
      const id = uid();
      await db.execute(
        "INSERT INTO CashSession (id, openedAt, openedBy, openingFloat, status, note) VALUES ($1, $2, $3, $4, 'OPEN', $5)",
        [id, nowIso(), input.userId ?? null, Math.max(0, Math.round(input.openingFloat || 0)), input.note ?? null],
      );
      return id;
    },

    async getActiveCashSession(): Promise<CashSessionSummary | null> {
      const rows = await db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} WHERE cs.status = 'OPEN' LIMIT 1`,
      );
      return rows[0] ? buildCashSummary(db, rows[0]) : null;
    },

    async addCashMovement(input: AddCashMovementInput): Promise<void> {
      const active = await db.select<{ id: string }[]>(
        "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
      );
      if (!active[0]) throw new Error("Belum ada shift terbuka");
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      await db.execute(
        "INSERT INTO CashMovement (id, sessionId, at, type, amount, note, userId) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [uid(), active[0].id, nowIso(), input.type, amt, input.note ?? null, input.userId ?? null],
      );
    },

    async closeCashSession(input: CloseCashSessionInput): Promise<void> {
      const rows = await db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} WHERE cs.status = 'OPEN' LIMIT 1`,
      );
      if (!rows[0]) throw new Error("Belum ada shift terbuka");
      const summary = await buildCashSummary(db, rows[0]);
      const counted = Math.max(0, Math.round(input.countedCash || 0));
      await db.execute(
        "UPDATE CashSession SET status = 'CLOSED', closedAt = $1, closedBy = $2, countedCash = $3, expectedCash = $4, note = COALESCE($5, note) WHERE id = $6",
        [nowIso(), input.userId ?? null, counted, summary.expectedCash, input.note ?? null, rows[0].id],
      );
    },

    async listCashSessions(limit = 50): Promise<CashSession[]> {
      return db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} ORDER BY cs.openedAt DESC LIMIT $1`,
        [limit],
      );
    },

    async getCashSessionSummary(id: string): Promise<CashSessionSummary | null> {
      const rows = await db.select<CashSession[]>(`${CASH_SESSION_SELECT} WHERE cs.id = $1`, [id]);
      return rows[0] ? buildCashSummary(db, rows[0]) : null;
    },

    // ---- Cadangan & pulihkan database ----
    async backupDatabase(dest: string): Promise<void> {
      await invoke("backup_database", { dest });
    },
    async restoreDatabase(src: string): Promise<void> {
      await invoke("restore_database", { src });
    },

    // ---- Pelanggan (CRM) ----
    async listCustomers(query?: string): Promise<CustomerRow[]> {
      const args: string[] = [];
      let filter = "WHERE c.isActive = 1";
      if (query && query.trim()) {
        const q = `%${query.trim().toLowerCase()}%`;
        args.push(q, q);
        filter += " AND (lower(c.name) LIKE $1 OR lower(COALESCE(c.phone, '')) LIKE $2)";
      }
      const rows = await db.select<(Omit<CustomerRow, "isActive"> & { isActive: number })[]>(
        `SELECT c.id, c.name, c.phone, c.address, c.note, c.isActive,
                COALESCE((SELECT SUM(r.amount - r.paidAmount) FROM Receivable r
                          WHERE r.customerId = c.id AND r.status = 'OPEN'), 0) AS outstanding,
                COALESCE((SELECT SUM(s.total) FROM Sale s
                          WHERE s.customerId = c.id AND s.status IN ('COMPLETED', 'RETURNED')), 0) AS totalSpent
         FROM Customer c ${filter} ORDER BY c.name`,
        args,
      );
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
    },

    async createCustomer(input: NewCustomerInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama pelanggan wajib diisi");
      const id = uid();
      await db.execute(
        "INSERT INTO Customer (id, name, phone, address, note, isActive, createdAt) VALUES ($1, $2, $3, $4, $5, 1, $6)",
        [id, name, input.phone?.trim() || null, input.address?.trim() || null, input.note?.trim() || null, nowIso()],
      );
      return id;
    },

    async updateCustomer(input: UpdateCustomerInput): Promise<void> {
      const sets: string[] = [];
      const args: (string | number | null)[] = [];
      const add = (col: string, val: string | number | null) => {
        args.push(val);
        sets.push(`${col} = $${args.length}`);
      };
      if (input.name !== undefined) add("name", input.name.trim());
      if (input.phone !== undefined) add("phone", input.phone?.trim() || null);
      if (input.address !== undefined) add("address", input.address?.trim() || null);
      if (input.note !== undefined) add("note", input.note?.trim() || null);
      if (input.isActive !== undefined) add("isActive", input.isActive ? 1 : 0);
      if (!sets.length) return;
      args.push(input.id);
      await db.execute(`UPDATE Customer SET ${sets.join(", ")} WHERE id = $${args.length}`, args);
    },

    async getCustomer(id: string): Promise<Customer | null> {
      const rows = await db.select<(Omit<Customer, "isActive"> & { isActive: number })[]>(
        "SELECT id, name, phone, address, note, isActive FROM Customer WHERE id = $1",
        [id],
      );
      return rows[0] ? { ...rows[0], isActive: !!rows[0].isActive } : null;
    },

    // ---- Piutang (kasbon) ----
    async listReceivables(opts): Promise<ReceivableRow[]> {
      const args: string[] = [];
      const where: string[] = [];
      if (opts?.customerId) {
        args.push(opts.customerId);
        where.push(`r.customerId = $${args.length}`);
      }
      if (opts?.status) {
        args.push(opts.status);
        where.push(`r.status = $${args.length}`);
      }
      const sql =
        `SELECT r.id, r.customerId, c.name AS customerName, r.saleId, s.number AS saleNumber,
                r.amount, r.paidAmount, (r.amount - r.paidAmount) AS remaining,
                r.status, r.createdAt, r.note
         FROM Receivable r
         LEFT JOIN Customer c ON c.id = r.customerId
         LEFT JOIN Sale s ON s.id = r.saleId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY r.createdAt DESC`;
      return db.select<ReceivableRow[]>(sql, args);
    },

    async listReceivablePayments(receivableId: string): Promise<ReceivablePaymentRow[]> {
      return db.select<ReceivablePaymentRow[]>(
        `SELECT rp.id, rp.at, rp.amount, rp.method, u.name AS userName, rp.note
         FROM ReceivablePayment rp LEFT JOIN User u ON u.id = rp.userId
         WHERE rp.receivableId = $1 ORDER BY rp.at DESC`,
        [receivableId],
      );
    },

    async payReceivable(input: PayReceivableInput): Promise<void> {
      const rows = await db.select<{ amount: number; paidAmount: number; status: string }[]>(
        "SELECT amount, paidAmount, status FROM Receivable WHERE id = $1",
        [input.receivableId],
      );
      const r = rows[0];
      if (!r) throw new Error("Piutang tidak ditemukan");
      if (r.status === "PAID") throw new Error("Piutang sudah lunas");
      const amt = Math.round(input.amount || 0);
      const remaining = r.amount - r.paidAmount;
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      if (amt > remaining)
        throw new Error(`Nominal melebihi sisa piutang (${remaining})`);
      const iso = nowIso();
      await db.execute(
        "INSERT INTO ReceivablePayment (id, receivableId, at, amount, method, userId, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [uid(), input.receivableId, iso, amt, input.method, input.userId ?? null, input.note ?? null],
      );
      const newPaid = r.paidAmount + amt;
      await db.execute(
        "UPDATE Receivable SET paidAmount = $1, status = $2 WHERE id = $3",
        [newPaid, newPaid >= r.amount ? "PAID" : "OPEN", input.receivableId],
      );
      // Pelunasan tunai saat shift terbuka → catat kas masuk agar laci konsisten.
      if (input.method === "CASH") {
        const active = await db.select<{ id: string }[]>(
          "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
        );
        if (active[0]) {
          await db.execute(
            "INSERT INTO CashMovement (id, sessionId, at, type, amount, note, userId) VALUES ($1, $2, $3, 'CASH_IN', $4, $5, $6)",
            [uid(), active[0].id, iso, amt, "Pelunasan piutang", input.userId ?? null],
          );
        }
      }
    },

    // ---- Pengeluaran operasional ----
    async listExpenses(opts): Promise<ExpenseRow[]> {
      const args: (string | number)[] = [];
      const where: string[] = [];
      if (opts?.fromISO) {
        args.push(opts.fromISO);
        where.push(`e.at >= $${args.length}`);
      }
      if (opts?.toISO) {
        args.push(opts.toISO);
        where.push(`e.at <= $${args.length}`);
      }
      args.push(opts?.limit ?? 200);
      const sql =
        `SELECT e.id, e.at, e.category, e.amount, e.note, u.name AS userName
         FROM Expense e LEFT JOIN User u ON u.id = e.userId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY e.at DESC LIMIT $${args.length}`;
      return db.select<ExpenseRow[]>(sql, args);
    },

    async createExpense(input: NewExpenseInput): Promise<string> {
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal pengeluaran harus lebih dari nol");
      const id = uid();
      await db.execute(
        "INSERT INTO Expense (id, at, category, amount, note, userId) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, input.at ?? nowIso(), input.category?.trim() || null, amt, input.note?.trim() || null, input.userId ?? null],
      );
      return id;
    },

    async deleteExpense(id: string): Promise<void> {
      await db.execute("DELETE FROM Expense WHERE id = $1", [id]);
    },

    async expensesTotal(fromISO: string, toISO: string): Promise<number> {
      const rows = await db.select<{ total: number }[]>(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM Expense WHERE at >= $1 AND at <= $2",
        [fromISO, toISO],
      );
      return rows[0]?.total ?? 0;
    },

    // ---- Batch & kedaluwarsa ----
    async addStockBatch(input: NewBatchInput): Promise<string> {
      const qty = Math.max(0, Math.round(input.qty || 0));
      const id = uid();
      await db.execute(
        "INSERT INTO StockBatch (id, variantId, batchNo, expiryDate, qty, note, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [id, input.variantId, input.batchNo?.trim() || null, input.expiryDate || null, qty, input.note?.trim() || null, nowIso()],
      );
      return id;
    },

    async listBatches(opts): Promise<StockBatchRow[]> {
      const args: (string | number)[] = [];
      const where: string[] = [];
      if (opts?.variantId) {
        args.push(opts.variantId);
        where.push(`b.variantId = $${args.length}`);
      }
      args.push(opts?.limit ?? 500);
      // expiryDate null diletakkan di akhir (kedaluwarsa dulu, tanpa tanggal terakhir).
      const sql =
        `SELECT b.id, b.variantId, p.name AS productName, v.name AS variantName,
                b.batchNo, b.expiryDate, b.qty, b.note, b.createdAt
         FROM StockBatch b
         JOIN ProductVariant v ON v.id = b.variantId
         JOIN Product p ON p.id = v.productId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY b.expiryDate IS NULL, b.expiryDate ASC LIMIT $${args.length}`;
      return db.select<StockBatchRow[]>(sql, args);
    },

    async deleteBatch(id: string): Promise<void> {
      await db.execute("DELETE FROM StockBatch WHERE id = $1", [id]);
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
            poId: input.purchaseOrderId ?? null,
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
      const p = await db.select<{ total: number }[]>(
        "SELECT COALESCE(SUM(total), 0) AS total FROM Purchase WHERE at >= $1 AND at <= $2 AND status = 'COMPLETED'",
        [fromISO, toISO],
      );
      const r = await db.select<{ total: number }[]>(
        "SELECT COALESCE(SUM(total), 0) AS total FROM PurchaseReturn WHERE at >= $1 AND at <= $2 AND status = 'COMPLETED'",
        [fromISO, toISO],
      );
      return (p[0]?.total ?? 0) - (r[0]?.total ?? 0); // neto (pembelian − retur)
    },

    async createPurchaseReturn(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang diretur");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah retur harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Biaya retur tidak valid");
      }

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
        "SELECT COUNT(*) AS c FROM PurchaseReturn WHERE at >= $1",
        [startOfDay],
      );
      const number = purchaseReturnNumber(now, (cnt[0]?.c ?? 0) + 1);
      const returnId = uid();
      const userId = input.userId ?? null;

      let total = 0;
      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      const shortages: string[] = [];
      for (const l of lines) {
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const costPerBase = Math.round(l.unitCost / factor);
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const run = running.get(l.variantId)!;
        if (baseQty > run.stock) {
          shortages.push(`${run.name} (retur ${baseQty}, stok ${run.stock})`);
          continue;
        }
        const newStock = run.stock - baseQty;
        // Rata-rata bergerak arus-keluar; biaya retur = HPP → HPP tetap.
        const newCost =
          newStock > 0
            ? Math.max(0, Math.round((run.stock * run.cost - baseQty * costPerBase) / newStock))
            : run.cost;
        run.stock = newStock;
        run.cost = newCost;
        itemRows.push({
          id: uid(),
          returnId,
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
          qty: -baseQty,
          ref: number,
          at: iso,
          userId,
        });
      }
      if (shortages.length)
        throw new Error(`Stok tidak cukup untuk retur: ${shortages.join("; ")}`);

      const variantCosts = [...running.entries()].map(([variantId, r]) => ({
        variantId,
        costPrice: r.cost,
      }));

      await invoke("create_purchase_return_tx", {
        payload: {
          return: {
            id: returnId,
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
      return { id: returnId, number, total };
    },

    async listPurchaseReturns(limit = 100): Promise<PurchaseRow[]> {
      return db.select<PurchaseRow[]>(
        `SELECT r.id, r.number, r.at, r.total,
                s.name AS supplierName,
                (SELECT COUNT(*) FROM PurchaseReturnItem i WHERE i.returnId = r.id) AS itemCount
         FROM PurchaseReturn r
         LEFT JOIN Supplier s ON s.id = r.supplierId
         WHERE r.status = 'COMPLETED'
         ORDER BY r.at DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async createPurchaseOrder(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang di pesanan");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah pesan harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Harga estimasi tidak valid");
      }
      const variantIds = [...new Set(lines.map((l) => l.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await db.select<
        { id: string; productId: string; productName: string; variantName: string }[]
      >(
        `SELECT v.id, v.productId, p.name AS productName, v.name AS variantName
         FROM ProductVariant v JOIN Product p ON p.id = v.productId
         WHERE v.id IN (${ph})`,
        variantIds,
      );
      const info = new Map(rows.map((r) => [r.id, r]));

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM PurchaseOrder WHERE at >= $1",
        [startOfDay],
      );
      const number = purchaseOrderNumber(now, (cnt[0]?.c ?? 0) + 1);
      const poId = uid();
      const userId = input.userId ?? null;

      let total = 0;
      const itemRows: Record<string, unknown>[] = [];
      for (const l of lines) {
        const r = info.get(l.variantId);
        if (!r) throw new Error("Varian tidak ditemukan");
        const factor = l.unitFactor || 1;
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const name =
          r.variantName && r.variantName !== "Default"
            ? `${r.productName} – ${r.variantName}`
            : r.productName;
        itemRows.push({
          id: uid(),
          poId,
          productId: r.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          unitCost: l.unitCost,
          lineTotal,
        });
      }

      await invoke("create_purchase_order_tx", {
        payload: {
          order: {
            id: poId,
            number,
            supplierId: input.supplierId ?? null,
            at: iso,
            total,
            note: input.note ?? null,
            userId,
          },
          items: itemRows,
        },
      });
      return { id: poId, number, total };
    },

    async listPurchaseOrders(limit = 100): Promise<PurchaseOrderRow[]> {
      return db.select<PurchaseOrderRow[]>(
        `SELECT po.id, po.number, po.at, po.status, po.total,
                s.name AS supplierName,
                (SELECT COUNT(*) FROM PurchaseOrderItem i WHERE i.poId = po.id) AS itemCount
         FROM PurchaseOrder po
         LEFT JOIN Supplier s ON s.id = po.supplierId
         ORDER BY po.at DESC
         LIMIT $1`,
        [Math.max(1, Math.round(limit))],
      );
    },

    async getPurchaseOrder(id: string): Promise<PurchaseOrderDetail | null> {
      const h = await db.select<Omit<PurchaseOrderDetail, "items">[]>(
        `SELECT po.id, po.number, po.at, po.supplierId, s.name AS supplierName,
                po.status, po.note, po.total
         FROM PurchaseOrder po
         LEFT JOIN Supplier s ON s.id = po.supplierId
         WHERE po.id = $1`,
        [id],
      );
      if (!h[0]) return null;
      const items = await db.select<PurchaseOrderDetail["items"]>(
        `SELECT id, productId, variantId, name, qty, unitName, unitFactor, unitCost, lineTotal
         FROM PurchaseOrderItem WHERE poId = $1`,
        [id],
      );
      return { ...h[0], items };
    },

    async cancelPurchaseOrder(id: string): Promise<void> {
      const r = await db.select<{ status: string }[]>(
        "SELECT status FROM PurchaseOrder WHERE id = $1",
        [id],
      );
      if (!r[0]) throw new Error("PO tidak ditemukan");
      if (r[0].status !== "OPEN")
        throw new Error("Hanya PO berstatus OPEN yang bisa dibatalkan");
      await db.execute("UPDATE PurchaseOrder SET status = 'CANCELLED' WHERE id = $1", [id]);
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

    async getReceiptConfig(): Promise<ReceiptConfig> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'receipt'",
      );
      if (r[0]) {
        try {
          return mergeReceiptConfig(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergeReceiptConfig(null);
    },

    async setReceiptConfig(cfg: ReceiptConfig) {
      const val = JSON.stringify(cfg);
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('receipt', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getPrintPrefs(): Promise<PrintPrefs> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'printPrefs'",
      );
      if (r[0]) {
        try {
          return mergePrintPrefs(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergePrintPrefs(null);
    },

    async setPrintPrefs(prefs: PrintPrefs) {
      const val = JSON.stringify(prefs);
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('printPrefs', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getSalesReport(fromISO: string, toISO: string): Promise<SalesReport> {
      const sales = await db.select<{ number: string; at: string; total: number }[]>(
        "SELECT number, at, total FROM Sale WHERE at >= $1 AND at <= $2 AND status IN ('COMPLETED', 'RETURNED') ORDER BY at",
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
         WHERE s.at >= $1 AND s.at <= $2 AND s.status IN ('COMPLETED', 'RETURNED')`,
        [fromISO, toISO],
      );
      const pays = await db.select<{ method: PayMethod; amount: number }[]>(
        `SELECT p.method, p.amount FROM Payment p JOIN Sale s ON s.id = p.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status IN ('COMPLETED', 'RETURNED')`,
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
