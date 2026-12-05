import { opnameNumber, transferNumber } from "@/domain/format";
import type {
  AdjustmentRow,
  StockLedgerRow,
  StockOpnameRow,
  StockTransferRow,
  Warehouse,
} from "@/domain/types";
import type { CreateTransferInput, Repo } from "../repo";
import type { Store } from "../mock-repo";
import { DEFAULT_WAREHOUSE_ID, uid } from "./helpers";

type InventorySlice = Pick<
  Repo,
  | "adjustVariantStock"
  | "listAdjustments"
  | "listStockLedger"
  | "listProductLedger"
  | "listWarehouses"
  | "createWarehouse"
  | "stockByWarehouse"
  | "createTransfer"
  | "listTransfers"
  | "postOpname"
  | "listOpnames"
>;

export interface MockInventoryContext {
  db: Store;
  variantStockOf: (variantId: string) => number;
}

/** Stok: penyesuaian, ledger, gudang, transfer antar-gudang, dan stock opname (mock). */
export function createMockInventoryRepo({
  db,
  variantStockOf,
}: MockInventoryContext): InventorySlice {
  return {
    async adjustVariantStock(variantId, delta, note, reason): Promise<void> {
      const d = Math.round(delta);
      if (!Number.isFinite(d) || d === 0)
        throw new Error("Jumlah penyesuaian tidak boleh nol");
      const v = db.variants.find((x) => x.id === variantId);
      if (!v) throw new Error("Varian tidak ditemukan");
      const rsn = reason?.trim() || null;
      db.movements.push({
        id: uid(),
        productId: v.productId,
        variantId,
        warehouseId: DEFAULT_WAREHOUSE_ID,
        type: "ADJUSTMENT",
        qty: d,
        ref: note?.trim() || rsn || "Penyesuaian manual",
        reason: rsn,
        at: new Date().toISOString(),
        userId: null,
      });
    },

    async listAdjustments(limit = 500): Promise<AdjustmentRow[]> {
      return [...db.movements]
        .filter((m) => m.type === "ADJUSTMENT")
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((m) => {
          const p = db.products.find((x) => x.id === m.productId);
          const v = db.variants.find((x) => x.id === m.variantId);
          return {
            id: m.id,
            at: m.at,
            productName: p?.name ?? "–",
            variantName: v?.name ?? "–",
            unit: p?.unit ?? "pcs",
            reason: m.reason ?? null,
            qty: m.qty,
            costPrice: v?.costPrice ?? 0,
          };
        });
    },

    async listStockLedger(limit = 200): Promise<StockLedgerRow[]> {
      return [...db.movements]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((m) => {
          const p = db.products.find((x) => x.id === m.productId);
          const v = db.variants.find((x) => x.id === m.variantId);
          const u = db.users.find((x) => x.id === m.userId);
          const w = db.warehouses.find((x) => x.id === m.warehouseId);
          return {
            id: m.id,
            at: m.at,
            type: m.type,
            qty: m.qty,
            ref: m.ref,
            productName: p?.name ?? "–",
            variantName: v?.name ?? "–",
            unitName: p?.unit ?? "pcs",
            warehouseName: w?.name ?? null,
            userName: u?.name ?? null,
          };
        });
    },

    async listProductLedger(productId: string, limit = 100): Promise<StockLedgerRow[]> {
      return [...db.movements]
        .filter((m) => m.productId === productId)
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((m) => {
          const p = db.products.find((x) => x.id === m.productId);
          const v = db.variants.find((x) => x.id === m.variantId);
          const u = db.users.find((x) => x.id === m.userId);
          const w = db.warehouses.find((x) => x.id === m.warehouseId);
          return {
            id: m.id,
            at: m.at,
            type: m.type,
            qty: m.qty,
            ref: m.ref,
            productName: p?.name ?? "–",
            variantName: v?.name ?? "–",
            unitName: p?.unit ?? "pcs",
            warehouseName: w?.name ?? null,
            userName: u?.name ?? null,
          };
        });
    },

    async postOpname(input): Promise<{ id: string; number: string; changed: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang dihitung");
      for (const l of lines) {
        if (!Number.isFinite(l.countedQty) || l.countedQty < 0)
          throw new Error("Jumlah hitung tidak valid");
        if (!db.variants.some((v) => v.id === l.variantId))
          throw new Error("Varian tidak ditemukan");
      }
      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seq = db.opnames.filter((o) => new Date(o.at).getTime() >= startOfDay).length + 1;
      const number = opnameNumber(now, seq);
      const opnameId = uid();
      const userId = input.userId ?? null;

      let changed = 0;
      for (const l of lines) {
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        const counted = Math.round(l.countedQty);
        const systemQty = variantStockOf(l.variantId);
        const diff = counted - systemQty;
        const name =
          variant.name && variant.name !== "Default"
            ? `${product?.name ?? ""} – ${variant.name}`
            : product?.name ?? "";
        db.opnameItems.push({
          id: uid(),
          opnameId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          unitName: product?.unit ?? "pcs",
          systemQty,
          countedQty: counted,
          diff,
        });
        if (diff !== 0) {
          changed += 1;
          db.movements.push({
            id: uid(),
            productId: variant.productId,
            variantId: l.variantId,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            type: "OPNAME",
            qty: diff,
            ref: number,
            at: iso,
            userId,
          });
        }
      }
      db.opnames.push({ id: opnameId, number, at: iso, note: input.note ?? null, userId });
      return { id: opnameId, number, changed };
    },

    async listOpnames(limit = 100): Promise<StockOpnameRow[]> {
      return [...db.opnames]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((o) => {
          const items = db.opnameItems.filter((i) => i.opnameId === o.id);
          return {
            id: o.id,
            number: o.number,
            at: o.at,
            note: o.note,
            itemCount: items.length,
            changed: items.filter((i) => i.diff !== 0).length,
            netDiff: items.reduce((s, i) => s + i.diff, 0),
          };
        });
    },

    async listWarehouses(): Promise<Warehouse[]> {
      return db.warehouses
        .filter((w) => w.isActive)
        .slice()
        .sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.name.localeCompare(b.name));
    },

    async createWarehouse(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama gudang wajib diisi");
      if (db.warehouses.some((w) => w.name.toLowerCase() === n.toLowerCase()))
        throw new Error(`Gudang "${n}" sudah ada`);
      const id = uid();
      db.warehouses.push({ id, name: n, isDefault: false, isActive: true });
      return id;
    },

    async stockByWarehouse(warehouseId: string): Promise<{ variantId: string; stock: number }[]> {
      const map = new Map<string, number>();
      for (const m of db.movements) {
        if (m.warehouseId !== warehouseId || !m.variantId) continue;
        map.set(m.variantId, (map.get(m.variantId) ?? 0) + m.qty);
      }
      return [...map.entries()].map(([variantId, stock]) => ({ variantId, stock }));
    },

    async createTransfer(input: CreateTransferInput): Promise<{ id: string; number: string }> {
      const { fromWarehouseId, toWarehouseId } = input;
      if (!fromWarehouseId || !toWarehouseId) throw new Error("Pilih gudang asal & tujuan");
      if (fromWarehouseId === toWarehouseId)
        throw new Error("Gudang asal & tujuan harus berbeda");
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang dipindah");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah pindah harus lebih dari 0");
        if (!db.variants.some((v) => v.id === l.variantId))
          throw new Error("Varian tidak ditemukan");
      }
      const srcStock = (vid: string) =>
        db.movements
          .filter((m) => m.warehouseId === fromWarehouseId && m.variantId === vid)
          .reduce((s, m) => s + m.qty, 0);
      const need = new Map<string, number>();
      for (const l of lines)
        need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.qty * (l.unitFactor || 1));
      const shortages: string[] = [];
      for (const [vid, q] of need) {
        const have = srcStock(vid);
        if (q > have) {
          const v = db.variants.find((x) => x.id === vid);
          const p = v ? db.products.find((x) => x.id === v.productId) : undefined;
          shortages.push(`${p?.name ?? vid} (pindah ${q}, tersedia ${have})`);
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
      ).getTime();
      const seq = db.transfers.filter((t) => new Date(t.at).getTime() >= startOfDay).length + 1;
      const number = transferNumber(now, seq);
      const transferId = uid();
      const userId = input.userId ?? null;

      for (const l of lines) {
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const name =
          variant.name && variant.name !== "Default"
            ? `${product?.name ?? ""} – ${variant.name}`
            : product?.name ?? "";
        db.transferItems.push({
          id: uid(),
          transferId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          baseQty,
        });
        db.movements.push({
          id: uid(),
          productId: variant.productId,
          variantId: l.variantId,
          warehouseId: fromWarehouseId,
          type: "TRANSFER",
          qty: -baseQty,
          ref: number,
          at: iso,
          userId,
        });
        db.movements.push({
          id: uid(),
          productId: variant.productId,
          variantId: l.variantId,
          warehouseId: toWarehouseId,
          type: "TRANSFER",
          qty: baseQty,
          ref: number,
          at: iso,
          userId,
        });
      }
      db.transfers.push({
        id: transferId,
        number,
        fromWarehouseId,
        toWarehouseId,
        at: iso,
        note: input.note ?? null,
        userId,
      });
      return { id: transferId, number };
    },

    async listTransfers(limit = 100): Promise<StockTransferRow[]> {
      return [...db.transfers]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((t) => ({
          id: t.id,
          number: t.number,
          at: t.at,
          note: t.note,
          fromName: db.warehouses.find((w) => w.id === t.fromWarehouseId)?.name ?? null,
          toName: db.warehouses.find((w) => w.id === t.toWarehouseId)?.name ?? null,
          itemCount: db.transferItems.filter((i) => i.transferId === t.id).length,
        }));
    },
  };
}
