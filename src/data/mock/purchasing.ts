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
import type { Store } from "../mock-repo";
import { DEFAULT_WAREHOUSE_ID, uid } from "./helpers";

export interface MockPurchasingContext {
  db: Store;
  variantStockOf: (variantId: string, warehouseId?: string) => number;
}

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
export function createMockPurchasingRepo({
  db,
  variantStockOf,
}: MockPurchasingContext): PurchasingSlice {
  return {
    // ---- Batch & kedaluwarsa ----
    async addStockBatch(input: NewBatchInput): Promise<string> {
      if (!db.variants.some((v) => v.id === input.variantId))
        throw new Error("Varian tidak ditemukan");
      const id = uid();
      db.stockBatches.push({
        id,
        variantId: input.variantId,
        batchNo: input.batchNo?.trim() || null,
        expiryDate: input.expiryDate || null,
        qty: Math.max(0, Math.round(input.qty || 0)),
        note: input.note?.trim() || null,
        createdAt: new Date().toISOString(),
      });
      return id;
    },

    async listBatches(opts): Promise<StockBatchRow[]> {
      const nameOf = (variantId: string) => {
        const v = db.variants.find((x) => x.id === variantId);
        const p = v ? db.products.find((pp) => pp.id === v.productId) : undefined;
        return { productName: p?.name ?? "", variantName: v?.name ?? "" };
      };
      // Sisa efektif FEFO dihitung atas SELURUH batch tiap varian vs stok terkini.
      const remaining = new Map<string, number>();
      for (const vid of new Set(db.stockBatches.map((b) => b.variantId))) {
        const all = db.stockBatches.filter((b) => b.variantId === vid);
        for (const [id, q] of fefoRemaining(all, variantStockOf(vid))) remaining.set(id, q);
      }
      return db.stockBatches
        .filter((b) => !opts?.variantId || b.variantId === opts.variantId)
        .slice()
        .sort((a, b) => {
          if (!a.expiryDate) return 1;
          if (!b.expiryDate) return -1;
          return a.expiryDate.localeCompare(b.expiryDate);
        })
        .slice(0, opts?.limit ?? 500)
        .map((b) => ({
          id: b.id,
          variantId: b.variantId,
          ...nameOf(b.variantId),
          batchNo: b.batchNo,
          expiryDate: b.expiryDate,
          qty: b.qty,
          remaining: remaining.get(b.id) ?? b.qty,
          note: b.note,
          createdAt: b.createdAt,
        }));
    },

    async deleteBatch(id: string): Promise<void> {
      db.stockBatches = db.stockBatches.filter((b) => b.id !== id);
    },

    async listSuppliers(): Promise<Supplier[]> {
      return db.suppliers
        .filter((s) => s.isActive)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createSupplier(input): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama supplier wajib diisi");
      const s: Supplier = {
        id: uid(),
        name,
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        isActive: true,
      };
      db.suppliers.push(s);
      return s.id;
    },

    async createPurchase(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang diterima");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah terima harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Harga beli tidak valid");
        if (!db.variants.some((v) => v.id === l.variantId))
          throw new Error("Varian tidak ditemukan");
      }
      // Validasi kredit sebelum ada mutasi (mock tak transaksional).
      if ((input.paymentType ?? "CASH") === "CREDIT" && !input.supplierId)
        throw new Error("Pembelian kredit butuh supplier untuk mencatat hutang.");

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seq =
        db.purchases.filter((p) => new Date(p.at).getTime() >= startOfDay).length + 1;
      const number = purchaseNumber(now, seq);
      const purchaseId = uid();
      const userId = input.userId ?? null;
      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;

      let total = 0;
      for (const l of lines) {
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const costPerBase = Math.round(l.unitCost / factor);
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        // Rata-rata bergerak: baca stok terkini global (termasuk baris sebelumnya).
        const curStock = variantStockOf(l.variantId);
        const newStock = curStock + baseQty;
        const newCost =
          newStock > 0
            ? Math.round((curStock * variant.costPrice + baseQty * costPerBase) / newStock)
            : variant.costPrice;
        variant.costPrice = newCost;
        const name =
          variant.name && variant.name !== "Default"
            ? `${product?.name ?? ""} – ${variant.name}`
            : product?.name ?? "";
        db.movements.push({
          id: uid(),
          productId: variant.productId,
          variantId: l.variantId,
          warehouseId,
          type: "PURCHASE",
          qty: baseQty,
          ref: number,
          at: iso,
          userId,
        });
        db.purchaseItems.push({
          id: uid(),
          purchaseId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          unitCost: l.unitCost,
          lineTotal,
          avgCostAfter: newCost,
        });
        // Batch & kedaluwarsa opsional (informatif) saat penerimaan.
        const batchNo = l.batchNo?.trim() || null;
        const expiryDate = l.expiryDate || null;
        if (batchNo || expiryDate) {
          db.stockBatches.push({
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
      db.purchases.push({
        id: purchaseId,
        number,
        supplierId: input.supplierId ?? null,
        at: iso,
        total,
        note: input.note ?? null,
        userId,
        poId: input.purchaseOrderId ?? null,
      });
      // Hutang supplier bila pembelian kredit/tempo (sisa setelah uang muka).
      const paymentType = input.paymentType ?? "CASH";
      const downPayment = Math.max(0, Math.round(input.downPayment ?? 0));
      const creditAmount = paymentType === "CREDIT" ? Math.max(0, total - downPayment) : 0;
      if (creditAmount > 0) {
        db.payables.push({
          id: uid(),
          supplierId: input.supplierId ?? null,
          purchaseId,
          amount: creditAmount,
          paidAmount: 0,
          status: "OPEN",
          dueDate: input.dueDate ?? null,
          createdAt: iso,
          note: null,
        });
      }
      if (input.purchaseOrderId) {
        const po = db.purchaseOrders.find((o) => o.id === input.purchaseOrderId);
        if (po) po.status = "RECEIVED";
      }
      return { id: purchaseId, number, total };
    },

    async listPurchases(limit = 100): Promise<PurchaseRow[]> {
      return [...db.purchases]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((pu) => ({
          id: pu.id,
          number: pu.number,
          at: pu.at,
          total: pu.total,
          supplierName: db.suppliers.find((s) => s.id === pu.supplierId)?.name ?? null,
          itemCount: db.purchaseItems.filter((pi) => pi.purchaseId === pu.id).length,
        }));
    },

    async purchasesTotal(fromISO: string, toISO: string): Promise<number> {
      const from = new Date(fromISO).getTime();
      const to = new Date(toISO).getTime();
      const inRange = (at: string) => {
        const t = new Date(at).getTime();
        return t >= from && t <= to;
      };
      const buy = db.purchases.filter((p) => inRange(p.at)).reduce((s, p) => s + p.total, 0);
      const ret = db.purchaseReturns
        .filter((r) => inRange(r.at))
        .reduce((s, r) => s + r.total, 0);
      return buy - ret; // neto
    },

    async createPurchaseReturn(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang diretur");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah retur harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Biaya retur tidak valid");
        if (!db.variants.some((v) => v.id === l.variantId))
          throw new Error("Varian tidak ditemukan");
      }
      // Validasi stok (gabung per varian dalam satuan dasar).
      const need = new Map<string, number>();
      for (const l of lines)
        need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.qty * (l.unitFactor || 1));
      const shortages: string[] = [];
      for (const [vid, q] of need) {
        const stock = variantStockOf(vid);
        if (q > stock) {
          const v = db.variants.find((x) => x.id === vid);
          const p = v ? db.products.find((x) => x.id === v.productId) : undefined;
          shortages.push(`${p?.name ?? vid} (retur ${q}, stok ${stock})`);
        }
      }
      if (shortages.length)
        throw new Error(`Stok tidak cukup untuk retur: ${shortages.join("; ")}`);

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seq =
        db.purchaseReturns.filter((r) => new Date(r.at).getTime() >= startOfDay).length + 1;
      const number = purchaseReturnNumber(now, seq);
      const returnId = uid();
      const userId = input.userId ?? null;

      let total = 0;
      for (const l of lines) {
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const costPerBase = Math.round(l.unitCost / factor);
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const curStock = variantStockOf(l.variantId);
        const newStock = curStock - baseQty;
        const newCost =
          newStock > 0
            ? Math.max(0, Math.round((curStock * variant.costPrice - baseQty * costPerBase) / newStock))
            : variant.costPrice;
        variant.costPrice = newCost;
        const name =
          variant.name && variant.name !== "Default"
            ? `${product?.name ?? ""} – ${variant.name}`
            : product?.name ?? "";
        db.movements.push({
          id: uid(),
          productId: variant.productId,
          variantId: l.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "RETURN",
          qty: -baseQty,
          ref: number,
          at: iso,
          userId,
        });
        db.purchaseReturnItems.push({
          id: uid(),
          returnId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          unitCost: l.unitCost,
          lineTotal,
          avgCostAfter: newCost,
        });
      }
      db.purchaseReturns.push({
        id: returnId,
        number,
        supplierId: input.supplierId ?? null,
        at: iso,
        total,
        note: input.note ?? null,
        userId,
      });
      return { id: returnId, number, total };
    },

    async listPurchaseReturns(limit = 100): Promise<PurchaseRow[]> {
      return [...db.purchaseReturns]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((r) => ({
          id: r.id,
          number: r.number,
          at: r.at,
          total: r.total,
          supplierName: db.suppliers.find((s) => s.id === r.supplierId)?.name ?? null,
          itemCount: db.purchaseReturnItems.filter((i) => i.returnId === r.id).length,
        }));
    },

    async createPurchaseOrder(input: CreatePurchaseInput): Promise<{ id: string; number: string; total: number }> {
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang di pesanan");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error("Jumlah pesan harus lebih dari 0");
        if (!Number.isFinite(l.unitCost) || l.unitCost < 0)
          throw new Error("Harga estimasi tidak valid");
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
      const seq =
        db.purchaseOrders.filter((o) => new Date(o.at).getTime() >= startOfDay).length + 1;
      const number = purchaseOrderNumber(now, seq);
      const poId = uid();
      const userId = input.userId ?? null;

      let total = 0;
      for (const l of lines) {
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        const factor = l.unitFactor || 1;
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const name =
          variant.name && variant.name !== "Default"
            ? `${product?.name ?? ""} – ${variant.name}`
            : product?.name ?? "";
        db.purchaseOrderItems.push({
          id: uid(),
          poId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitName: l.unitName,
          unitFactor: factor,
          unitCost: l.unitCost,
          lineTotal,
        });
      }
      db.purchaseOrders.push({
        id: poId,
        number,
        supplierId: input.supplierId ?? null,
        at: iso,
        status: "OPEN",
        total,
        note: input.note ?? null,
        userId,
      });
      return { id: poId, number, total };
    },

    async listPurchaseOrders(limit = 100): Promise<PurchaseOrderRow[]> {
      return [...db.purchaseOrders]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(limit)))
        .map((o) => ({
          id: o.id,
          number: o.number,
          at: o.at,
          status: o.status,
          total: o.total,
          supplierName: db.suppliers.find((s) => s.id === o.supplierId)?.name ?? null,
          itemCount: db.purchaseOrderItems.filter((i) => i.poId === o.id).length,
        }));
    },

    async getPurchaseOrder(id: string): Promise<PurchaseOrderDetail | null> {
      const o = db.purchaseOrders.find((x) => x.id === id);
      if (!o) return null;
      return {
        id: o.id,
        number: o.number,
        at: o.at,
        supplierId: o.supplierId,
        supplierName: db.suppliers.find((s) => s.id === o.supplierId)?.name ?? null,
        status: o.status,
        note: o.note,
        total: o.total,
        items: db.purchaseOrderItems
          .filter((i) => i.poId === id)
          .map((i) => ({
            id: i.id,
            productId: i.productId,
            variantId: i.variantId,
            name: i.name,
            qty: i.qty,
            unitName: i.unitName,
            unitFactor: i.unitFactor,
            unitCost: i.unitCost,
            lineTotal: i.lineTotal,
          })),
      };
    },

    async cancelPurchaseOrder(id: string): Promise<void> {
      const o = db.purchaseOrders.find((x) => x.id === id);
      if (!o) throw new Error("PO tidak ditemukan");
      if (o.status !== "OPEN")
        throw new Error("Hanya PO berstatus OPEN yang bisa dibatalkan");
      o.status = "CANCELLED";
    },
  };
}
