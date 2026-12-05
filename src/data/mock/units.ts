import type { CustomerGroup } from "@/domain/types";
import type { Repo } from "../repo";
import type { Store } from "../mock-repo";
import { uid } from "./helpers";

type UnitsSlice = Pick<
  Repo,
  | "addProductUnit"
  | "deleteProductUnit"
  | "listCustomerGroups"
  | "createCustomerGroup"
  | "setVariantPrices"
>;

export interface MockUnitsContext {
  db: Store;
}

/** Satuan produk, grup pelanggan, dan harga khusus per varian (mock). */
export function createMockUnitsRepo({ db }: MockUnitsContext): UnitsSlice {
  return {
    async addProductUnit(productId, input): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama satuan wajib diisi");
      const factor = Math.round(input.factor);
      if (!Number.isFinite(factor) || factor < 1)
        throw new Error("Faktor konversi harus bilangan ≥ 1");
      if (!db.products.some((p) => p.id === productId))
        throw new Error("Produk tidak ditemukan");
      if (
        db.productUnits.some(
          (u) =>
            u.productId === productId &&
            u.isActive &&
            u.name.toLowerCase() === name.toLowerCase(),
        )
      )
        throw new Error(`Satuan "${name}" sudah ada`);
      const id = uid();
      db.productUnits.push({
        id,
        productId,
        name,
        factor,
        isBase: false,
        isActive: true,
      });
      return id;
    },

    async deleteProductUnit(id: string): Promise<void> {
      const u = db.productUnits.find((x) => x.id === id);
      if (!u) throw new Error("Satuan tidak ditemukan");
      if (u.isBase) throw new Error("Satuan dasar tidak dapat dihapus");
      db.productUnits = db.productUnits.filter((x) => x.id !== id);
    },

    async listCustomerGroups(): Promise<CustomerGroup[]> {
      return db.customerGroups
        .filter((g) => g.isActive)
        .slice()
        .sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.name.localeCompare(b.name));
    },

    async createCustomerGroup(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama grup wajib diisi");
      if (db.customerGroups.some((g) => g.name.toLowerCase() === n.toLowerCase()))
        throw new Error(`Grup "${n}" sudah ada`);
      const id = uid();
      db.customerGroups.push({ id, name: n, isDefault: false, isActive: true });
      return id;
    },

    async setVariantPrices(variantId, prices): Promise<void> {
      if (!db.variants.some((v) => v.id === variantId))
        throw new Error("Varian tidak ditemukan");
      db.variantPrices = db.variantPrices.filter((p) => p.variantId !== variantId);
      for (const p of prices) {
        const price = Math.round(p.price);
        if (!Number.isFinite(price) || price < 0) continue;
        db.variantPrices.push({
          id: uid(),
          variantId,
          groupId: p.groupId,
          unitName: p.unitName,
          minQty: Math.max(1, Math.round(p.minQty || 1)),
          price,
        });
      }
    },
  };
}
