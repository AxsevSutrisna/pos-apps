import { invoke } from "@tauri-apps/api/core";
import {
  purchaseNumber,
  purchaseOrderNumber,
  purchaseReturnNumber,
} from "@/domain/format";
import { fefoRemaining } from "@/domain/batch";
import type {
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseRow,
  StockBatchRow,
  Supplier,
} from "@/domain/types";
import type { CreatePurchaseInput, NewBatchInput, Repo } from "../repo";
import type { SqliteContext } from "./context";
import { DEFAULT_WAREHOUSE_ID, nowIso, uid } from "./helpers";

type PurchasingSlice = Pick<
  Repo,
  | "addStockBatch"
  | "listBatches"
  | "deleteBatch"
  | "listSuppliers"
  | "createSupplier"
  | "createPurchase"
  | "listPurchases"
  | "purchasesTotal"
  | "createPurchaseReturn"
  | "listPurchaseReturns"
  | "createPurchaseOrder"
  | "listPurchaseOrders"
  | "getPurchaseOrder"
  | "cancelPurchaseOrder"
>;

/** Pembelian: supplier, batch, penerimaan, retur, dan pesanan (PO). */
export function createPurchasingRepo({ db }: SqliteContext): PurchasingSlice {
  return {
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
      const rows = await db.select<Omit<StockBatchRow, "remaining">[]>(sql, args);
      if (!rows.length) return [];
      // Sisa efektif per batch (FEFO) berdasarkan stok terkini tiap varian.
      const variantIds = [...new Set(rows.map((r) => r.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const stockRows = await db.select<{ variantId: string; stock: number }[]>(
        `SELECT variantId, COALESCE(SUM(qty), 0) AS stock
         FROM StockMovement WHERE variantId IN (${ph}) GROUP BY variantId`,
        variantIds,
      );
      const stockOf = new Map(stockRows.map((s) => [s.variantId, s.stock]));
      const remaining = new Map<string, number>();
      for (const vid of variantIds) {
        const vrows = rows.filter((r) => r.variantId === vid);
        const rem = fefoRemaining(vrows, stockOf.get(vid) ?? 0);
        for (const [id, q] of rem) remaining.set(id, q);
      }
      return rows.map((r) => ({ ...r, remaining: remaining.get(r.id) ?? r.qty }));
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
      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;

      let total = 0;
      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      const batchRows: Record<string, unknown>[] = [];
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
          warehouseId,
          qty: baseQty,
          ref: number,
          at: iso,
          userId,
        });
        const batchNo = l.batchNo?.trim() || null;
        const expiryDate = l.expiryDate || null;
        if (batchNo || expiryDate) {
          batchRows.push({
            id: uid(),
            variantId: l.variantId,
            batchNo,
            expiryDate,
            qty: baseQty,
            note: `Penerimaan ${number}`,
            createdAt: iso,
          });
        }
      }
      const variantCosts = [...running.entries()].map(([variantId, r]) => ({
        variantId,
        costPrice: r.cost,
      }));

      // Hutang supplier bila pembelian kredit/tempo (sisa setelah uang muka).
      const paymentType = input.paymentType ?? "CASH";
      if (paymentType === "CREDIT" && !input.supplierId)
        throw new Error("Pembelian kredit butuh supplier untuk mencatat hutang.");
      const downPayment = Math.max(0, Math.round(input.downPayment ?? 0));
      const creditAmount = paymentType === "CREDIT" ? Math.max(0, total - downPayment) : 0;
      const payable =
        creditAmount > 0
          ? {
              id: uid(),
              supplierId: input.supplierId,
              purchaseId,
              amount: creditAmount,
              dueDate: input.dueDate ?? null,
              createdAt: iso,
              note: null,
            }
          : null;

      await invoke("create_purchase_tx", {
        payload: {
          purchase: {
            id: purchaseId,
            number,
            supplierId: input.supplierId ?? null,
            warehouseId,
            at: iso,
            total,
            note: input.note ?? null,
            userId,
            poId: input.purchaseOrderId ?? null,
          },
          items: itemRows,
          movements: movementRows,
          variantCosts,
          batches: batchRows,
          payable,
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
  };
}
