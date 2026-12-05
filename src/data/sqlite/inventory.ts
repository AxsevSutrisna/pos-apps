import { invoke } from "@tauri-apps/api/core";
import { opnameNumber, transferNumber } from "@/domain/format";
import type {
  AdjustmentRow,
  StockLedgerRow,
  StockOpnameRow,
  StockTransferRow,
  Warehouse,
} from "@/domain/types";
import type { CreateTransferInput, Repo } from "../repo";
import type { SqliteContext } from "./context";
import { DEFAULT_WAREHOUSE_ID, nowIso, uid } from "./helpers";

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

/** Stok: penyesuaian, ledger, gudang, transfer antar-gudang, dan stock opname. */
export function createInventoryRepo({ db }: SqliteContext): InventorySlice {
  return {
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
  };
}
