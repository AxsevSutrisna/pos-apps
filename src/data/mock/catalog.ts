import type {
  Barcode,
  Category,
  Product,
  ProductVariant,
  ProductWithVariants,
  VariantRow,
} from "@/domain/types";
import type {
  CreateProductFullInput,
  NewProductInput,
  NewVariantInput,
  Repo,
  UpdateProductInput,
  UpdateVariantInput,
} from "../repo";
import type { Store } from "../mock-repo";
import { DEFAULT_WAREHOUSE_ID, uid } from "./helpers";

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

export interface MockCatalogContext {
  db: Store;
  variantRow: (v: ProductVariant, warehouseId?: string) => VariantRow;
}

/** Produk, kategori, varian, dan barcode (mock). */
export function createMockCatalogRepo({
  db,
  variantRow,
}: MockCatalogContext): CatalogSlice {
  return {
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

      const taxRate = Math.min(1, Math.max(0, Number(input.taxRate) || 0));
      const product: Product = {
        id: uid(),
        name,
        sku,
        categoryId,
        unit: input.unit?.trim() || "pcs",
        costPrice: Math.round(input.costPrice),
        sellPrice: Math.round(input.sellPrice),
        taxRate,
        isActive: true,
      };
      db.products.push(product);
      // Satuan dasar produk (konversi; stok dalam satuan ini).
      db.productUnits.push({
        id: uid(),
        productId: product.id,
        name: product.unit,
        factor: 1,
        isBase: true,
        isActive: true,
      });

      // Varian default per produk (fondasi P1) — dibuat sebelum barcode.
      const variant: ProductVariant = {
        id: uid(),
        productId: product.id,
        name: "Default",
        sku,
        costPrice: product.costPrice,
        sellPrice: product.sellPrice,
        taxRate,
        isActive: true,
        minStock: Math.max(0, Math.round(input.minStock ?? 5)),
        isArchived: false,
      };
      db.variants.push(variant);

      if (barcode)
        db.barcodes.push({
          id: uid(),
          code: barcode,
          productId: product.id,
          variantId: variant.id,
        });

      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        db.movements.push({
          id: uid(),
          productId: product.id,
          variantId: variant.id,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "OPNAME",
          qty: opening,
          ref: "STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
      return product.id;
    },

    async createProductWithVariants(input: CreateProductFullInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      const specs = input.variants ?? [];
      if (specs.length === 0) throw new Error("Produk harus punya minimal 1 varian");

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
          if (db.variants.some((v) => v.sku === sku))
            throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        }
        const bc = s.barcode?.trim();
        if (bc) {
          if (seenBc.has(bc.toLowerCase())) throw new Error(`Barcode "${bc}" duplikat di daftar`);
          seenBc.add(bc.toLowerCase());
          if (db.barcodes.some((b) => b.code === bc)) throw new Error(`Barcode "${bc}" sudah dipakai`);
        }
      }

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

      const baseUnit = input.unit?.trim() || "pcs";
      const first = specs[0];
      const product: Product = {
        id: uid(),
        name,
        sku: null,
        categoryId,
        unit: baseUnit,
        costPrice: Math.round(first.costPrice),
        sellPrice: Math.round(first.sellPrice),
        taxRate: Math.min(1, Math.max(0, Number(first.taxRate) || 0)),
        isActive: true,
      };
      db.products.push(product);
      db.productUnits.push({
        id: uid(),
        productId: product.id,
        name: baseUnit,
        factor: 1,
        isBase: true,
        isActive: true,
      });

      for (const s of specs) {
        const variant: ProductVariant = {
          id: uid(),
          productId: product.id,
          name: (s.name ?? "").trim() || "Default",
          sku: s.sku?.trim() || null,
          costPrice: Math.round(s.costPrice),
          sellPrice: Math.round(s.sellPrice),
          taxRate: Math.min(1, Math.max(0, Number(s.taxRate) || 0)),
          isActive: true,
          minStock: Math.max(0, Math.round(s.minStock ?? 5)),
          isArchived: false,
        };
        db.variants.push(variant);
        const bc = s.barcode?.trim();
        if (bc)
          db.barcodes.push({ id: uid(), code: bc, productId: product.id, variantId: variant.id });
        const opening = Math.round(s.openingStock ?? 0);
        if (opening > 0)
          db.movements.push({
            id: uid(),
            productId: product.id,
            variantId: variant.id,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            type: "OPNAME",
            qty: opening,
            ref: "STOK-AWAL",
            at: new Date().toISOString(),
            userId: null,
          });
      }
      return product.id;
    },

    async updateProduct(input: UpdateProductInput): Promise<void> {
      const p = db.products.find((x) => x.id === input.id);
      if (!p) throw new Error("Produk tidak ditemukan");
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw new Error("Nama produk wajib diisi");
        p.name = name;
      }
      if (input.categoryId !== undefined) p.categoryId = input.categoryId;
      if (input.isActive !== undefined) p.isActive = input.isActive;
      if (input.unit !== undefined) {
        const unit = input.unit.trim() || "pcs";
        p.unit = unit;
        const base = db.productUnits.find((u) => u.productId === p.id && u.isBase);
        if (base) base.name = unit;
      }
    },

    async listCategories(): Promise<Category[]> {
      return [...db.categories]
        .map((c) => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createCategory(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      const ex = db.categories.find((c) => c.name.toLowerCase() === n.toLowerCase());
      if (ex) return ex.id;
      const cat: Category = { id: uid(), name: n };
      db.categories.push(cat);
      return cat.id;
    },

    async updateCategory(id: string, name: string): Promise<void> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      if (db.categories.some((c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase()))
        throw new Error(`Kategori "${n}" sudah ada`);
      const c = db.categories.find((x) => x.id === id);
      if (c) c.name = n;
    },

    async deleteCategory(id: string): Promise<void> {
      for (const p of db.products) if (p.categoryId === id) p.categoryId = null;
      db.categories = db.categories.filter((c) => c.id !== id);
    },

    async listCatalog(warehouseId?: string): Promise<ProductWithVariants[]> {
      return db.products
        .map((p) => {
          const cat = db.categories.find((c) => c.id === p.categoryId);
          const variants = db.variants
            .filter((v) => v.productId === p.id && !v.isArchived)
            .map((v) => variantRow(v, warehouseId))
            .sort((a, b) => a.variantName.localeCompare(b.variantName));
          const units = db.productUnits
            .filter((u) => u.productId === p.id && u.isActive)
            .sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0) || a.factor - b.factor)
            .map((u) => ({ id: u.id, name: u.name, factor: u.factor, isBase: u.isBase }));
          return {
            id: p.id,
            name: p.name,
            categoryId: p.categoryId,
            categoryName: cat?.name ?? null,
            unit: p.unit,
            isActive: p.isActive,
            variants,
            units,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async findVariantByCode(raw, warehouseId?: string): Promise<VariantRow | null> {
      const code = raw.trim();
      if (!code) return null;
      const activeProduct = (pid: string) =>
        db.products.some((p) => p.id === pid && p.isActive);
      const bc = db.barcodes.find((b) => b.code === code);
      if (bc) {
        const v = db.variants.find((x) => x.id === bc.variantId && x.isActive && !x.isArchived);
        if (v && activeProduct(v.productId)) return variantRow(v, warehouseId);
      }
      const lower = code.toLowerCase();
      const v = db.variants.find((x) => {
        if (!x.isActive || x.isArchived || !activeProduct(x.productId)) return false;
        const p = db.products.find((pp) => pp.id === x.productId);
        return (
          x.sku === code ||
          x.name.toLowerCase().includes(lower) ||
          (p?.name.toLowerCase().includes(lower) ?? false)
        );
      });
      return v ? variantRow(v, warehouseId) : null;
    },

    async createVariant(productId, input: NewVariantInput): Promise<string> {
      const name = input.name.trim() || "Default";
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");
      if (!db.products.some((p) => p.id === productId))
        throw new Error("Produk tidak ditemukan");
      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku && db.variants.some((v) => v.sku === sku))
        throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
      if (barcode && db.barcodes.some((b) => b.code === barcode))
        throw new Error(`Barcode "${barcode}" sudah dipakai`);
      const variant: ProductVariant = {
        id: uid(),
        productId,
        name,
        sku,
        costPrice: Math.round(input.costPrice),
        sellPrice: Math.round(input.sellPrice),
        taxRate: Math.min(1, Math.max(0, Number(input.taxRate) || 0)),
        isActive: true,
        minStock: Math.max(0, Math.round(input.minStock ?? 5)),
        isArchived: false,
      };
      db.variants.push(variant);
      if (barcode)
        db.barcodes.push({ id: uid(), code: barcode, productId, variantId: variant.id });
      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        db.movements.push({
          id: uid(),
          productId,
          variantId: variant.id,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "OPNAME",
          qty: opening,
          ref: "STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
      return variant.id;
    },

    async updateVariant(input: UpdateVariantInput): Promise<void> {
      const v = db.variants.find((x) => x.id === input.id);
      if (!v) throw new Error("Varian tidak ditemukan");
      if (input.name !== undefined && input.name.trim()) v.name = input.name.trim();
      if (input.costPrice !== undefined) v.costPrice = Math.round(Math.max(0, input.costPrice));
      if (input.sellPrice !== undefined) v.sellPrice = Math.round(Math.max(0, input.sellPrice));
      if (input.taxRate !== undefined)
        v.taxRate = Math.min(1, Math.max(0, Number(input.taxRate) || 0));
      if (input.isActive !== undefined) v.isActive = input.isActive;
      if (input.minStock !== undefined) v.minStock = Math.max(0, Math.round(input.minStock));
      if (input.sku !== undefined) {
        const sku = input.sku?.trim() || null;
        if (sku && db.variants.some((x) => x.id !== v.id && x.sku === sku))
          throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        v.sku = sku;
      }
      if (input.barcode !== undefined) {
        const barcode = input.barcode?.trim() || null;
        if (barcode && db.barcodes.some((b) => b.code === barcode && b.variantId !== v.id))
          throw new Error(`Barcode "${barcode}" sudah dipakai`);
        db.barcodes = db.barcodes.filter((b) => b.variantId !== v.id);
        if (barcode)
          db.barcodes.push({ id: uid(), code: barcode, productId: v.productId, variantId: v.id });
      }
    },

    async deleteVariant(id: string): Promise<void> {
      const v = db.variants.find((x) => x.id === id && !x.isArchived);
      if (!v) throw new Error("Varian tidak ditemukan");
      const count = db.variants.filter(
        (x) => x.productId === v.productId && !x.isArchived,
      ).length;
      if (count <= 1) throw new Error("Produk harus punya minimal 1 varian aktif");
      // Pernah dipakai (terjual / ada pergerakan) → arsipkan agar riwayat utuh;
      // bila belum tersentuh → hapus bersih.
      const used =
        db.saleItems.some((si) => si.variantId === id) ||
        db.movements.some((m) => m.variantId === id);
      db.barcodes = db.barcodes.filter((b) => b.variantId !== id); // bebaskan barcode
      if (used) {
        v.isArchived = true;
        v.isActive = false;
      } else {
        db.movements = db.movements.filter((m) => m.variantId !== id);
        db.variants = db.variants.filter((x) => x.id !== id);
      }
    },

    async listVariantBarcodes(variantId: string): Promise<Barcode[]> {
      return db.barcodes
        .filter((b) => b.variantId === variantId)
        .map((b) => ({ ...b }))
        .sort((a, b) => a.code.localeCompare(b.code));
    },

    async addVariantBarcode(variantId: string, code: string): Promise<string> {
      const c = code.trim();
      if (!c) throw new Error("Barcode wajib diisi");
      const v = db.variants.find((x) => x.id === variantId);
      if (!v) throw new Error("Varian tidak ditemukan");
      if (db.barcodes.some((b) => b.code === c)) throw new Error(`Barcode "${c}" sudah dipakai`);
      const id = uid();
      db.barcodes.push({ id, code: c, productId: v.productId, variantId });
      return id;
    },

    async removeVariantBarcode(id: string): Promise<void> {
      db.barcodes = db.barcodes.filter((b) => b.id !== id);
    },
  };
}
