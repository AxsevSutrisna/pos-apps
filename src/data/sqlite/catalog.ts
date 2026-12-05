import type { Barcode, Category, ProductWithVariants, VariantRow } from "@/domain/types";
import type {
  CreateProductFullInput,
  NewProductInput,
  NewVariantInput,
  Repo,
  UpdateProductInput,
  UpdateVariantInput,
} from "../repo";
import type { SqliteContext } from "./context";
import {
  DEFAULT_WAREHOUSE_ID,
  nowIso,
  toVariantRow,
  uid,
  VARIANT_BC_JOIN,
  variantStockJoin,
  type VariantDbRow,
} from "./helpers";

type CatalogSlice = Pick<
  Repo,
  | "createProduct"
  | "createProductWithVariants"
  | "updateProduct"
  | "listCategories"
  | "createCategory"
  | "updateCategory"
  | "deleteCategory"
  | "listCatalog"
  | "findVariantByCode"
  | "createVariant"
  | "updateVariant"
  | "deleteVariant"
  | "listVariantBarcodes"
  | "addVariantBarcode"
  | "removeVariantBarcode"
>;

/** Produk, kategori, varian, dan barcode. */
export function createCatalogRepo({ db }: SqliteContext): CatalogSlice {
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
      const taxRate = Math.min(1, Math.max(0, Number(input.taxRate) || 0));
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
          taxRate,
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
        [variantId, id, sku, Math.round(input.costPrice), Math.round(input.sellPrice), taxRate, minStock, ts],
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
      const firstTax = Math.min(1, Math.max(0, Number(first.taxRate) || 0));
      await db.execute(
        `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, 1, $8, $8)`,
        [id, name, categoryId, baseUnit, Math.round(first.costPrice), Math.round(first.sellPrice), firstTax, ts],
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
        const taxRate = Math.min(1, Math.max(0, Number(s.taxRate) || 0));
        const variantId = uid();
        await db.execute(
          `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, minStock, createdAt)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
          [variantId, id, vn, sku, Math.round(s.costPrice), Math.round(s.sellPrice), taxRate, minStock, ts],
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

    async listCatalog(warehouseId?: string): Promise<ProductWithVariants[]> {
      const stockJoin = warehouseId ? variantStockJoin("$1") : variantStockJoin();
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
         ${stockJoin}
         WHERE v.isArchived = 0
         ORDER BY p.name, v.name`,
        warehouseId ? [warehouseId] : [],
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

    async findVariantByCode(raw, warehouseId?: string): Promise<VariantRow | null> {
      const code = raw.trim();
      if (!code) return null;
      const stockJoin = warehouseId ? variantStockJoin("$2") : variantStockJoin();
      const args = warehouseId ? [code, warehouseId] : [code];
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
         ${stockJoin}
         WHERE b.code = $1 AND v.isActive = 1 AND v.isArchived = 0 AND p.isActive = 1
         LIMIT 1`,
        args,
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
         ${stockJoin}
         WHERE v.isActive = 1 AND v.isArchived = 0 AND p.isActive = 1
           AND (v.sku = $1 OR p.name LIKE '%' || $1 || '%' OR v.name LIKE '%' || $1 || '%')
         ORDER BY p.name, v.name
         LIMIT 1`,
        args,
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
      const taxRate = Math.min(1, Math.max(0, Number(input.taxRate) || 0));
      await db.execute(
        `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, minStock, createdAt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
        [id, productId, name, sku, Math.round(input.costPrice), Math.round(input.sellPrice), taxRate, minStock, ts],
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
      if (input.taxRate !== undefined)
        await db.execute("UPDATE ProductVariant SET taxRate = $1 WHERE id = $2", [
          Math.min(1, Math.max(0, Number(input.taxRate) || 0)),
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
  };
}
