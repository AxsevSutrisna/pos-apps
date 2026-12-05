import type { CustomerGroup } from "@/domain/types";
import type { Repo } from "../repo";
import type { SqliteContext } from "./context";
import { nowIso, uid } from "./helpers";

type UnitsSlice = Pick<
  Repo,
  | "addProductUnit"
  | "deleteProductUnit"
  | "listCustomerGroups"
  | "createCustomerGroup"
  | "setVariantPrices"
>;

/** Satuan produk, grup pelanggan, dan harga khusus per varian. */
export function createUnitsRepo({ db }: SqliteContext): UnitsSlice {
  return {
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
  };
}
