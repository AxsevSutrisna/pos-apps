import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import { invoiceNumber } from "@/domain/format";
import type {
  HeldSaleRow,
  SaleDetail,
  SaleDetailItem,
  SaleItem,
  SaleListRow,
  StockMovement,
} from "@/domain/types";
import type {
  CreateSaleInput,
  CreateSaleReturnInput,
  HeldSaleData,
  HoldSaleInput,
  Repo,
  SaleWithItems,
} from "../repo";
import type { Store } from "../mock-repo";
import { DEFAULT_WAREHOUSE_ID, uid } from "./helpers";

export interface MockSalesContext {
  db: Store;
  variantStockOf: (variantId: string, warehouseId?: string) => number;
}

type SalesSlice = Pick<
  Repo,
  | "createSale"
  | "holdSale"
  | "listHeldSales"
  | "getHeldSale"
  | "deleteHeldSale"
  | "listSales"
  | "getSaleDetail"
  | "voidSale"
  | "createSaleReturn"
>;

/** Penjualan: transaksi, tahan/panggil, riwayat, void, dan retur. */
export function createMockSalesRepo({ db, variantStockOf }: MockSalesContext): SalesSlice {
  return {
    async createSale(input: CreateSaleInput): Promise<SaleWithItems> {
      if (!input.items.length) throw new Error("Keranjang kosong");

      // Validasi: qty positif, varian ada & stok cukup (anti-oversell). Dilakukan
      // sebelum mutasi apa pun sehingga tak ada penjualan separuh jadi (in-memory).
      const need = new Map<string, { name: string; qty: number }>();
      for (const l of input.items) {
        if (!Number.isFinite(l.qty) || l.qty <= 0)
          throw new Error(`Jumlah tidak valid untuk "${l.name}"`);
        const e = need.get(l.variantId) ?? { name: l.name, qty: 0 };
        e.qty += l.qty * (l.unitFactor || 1); // kebutuhan dalam satuan dasar
        need.set(l.variantId, e);
      }
      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;
      const shortages: string[] = [];
      for (const [vid, n] of need) {
        if (!db.variants.some((v) => v.id === vid))
          throw new Error(`Varian "${n.name}" tidak ditemukan`);
        const stock = variantStockOf(vid, warehouseId);
        if (n.qty > stock) shortages.push(`${n.name} (minta ${n.qty}, stok ${stock})`);
      }
      if (shortages.length)
        throw new Error(`Stok tidak cukup untuk: ${shortages.join("; ")}`);

      const totals = calcTotals(input.items, input.orderDiscount ?? 0);
      const paid = input.payments.reduce((sum, p) => sum + p.amount, 0);
      const customerId = input.customerId ?? null;
      const creditAmount = Math.max(0, totals.total - paid);
      if (creditAmount > 0 && !customerId)
        throw new Error(
          "Pembayaran kurang dari total. Pilih pelanggan untuk mencatat sisanya sebagai piutang.",
        );
      const change = changeFor(totals.total, paid);

      const now = new Date();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seqToday =
        db.sales.filter((s) => new Date(s.at).getTime() >= startOfDay).length + 1;
      const number = invoiceNumber(now, seqToday);

      const sale = {
        id: uid(),
        number,
        at: now.toISOString(),
        cashierId: input.cashierId ?? null,
        status: "COMPLETED" as const,
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change,
        note: input.note ?? null,
        refSaleId: null,
        customerId,
      };
      db.sales.push(sale);
      if (creditAmount > 0 && customerId) {
        db.receivables.push({
          id: uid(),
          customerId,
          saleId: sale.id,
          amount: creditAmount,
          paidAmount: 0,
          status: "OPEN",
          createdAt: sale.at,
          note: null,
        });
      }

      const items = input.items.map((l: CartLine) => {
        const variant = db.variants.find((v) => v.id === l.variantId);
        const factor = l.unitFactor || 1;
        const si: SaleItem = {
          id: uid(),
          saleId: sale.id,
          productId: variant?.productId ?? l.productId,
          variantId: l.variantId,
          name: l.name,
          qty: l.qty, // dalam satuan terjual
          price: l.price, // per satuan terjual
          cost: (variant?.costPrice ?? 0) * factor, // HPP per satuan terjual
          unitName: l.unitName,
          unitFactor: factor,
          discount: l.discount ?? 0,
          lineTotal: lineTotal(l),
        };
        db.saleItems.push(si);
        db.movements.push({
          id: uid(),
          productId: si.productId,
          variantId: l.variantId,
          warehouseId,
          type: "SALE",
          qty: -(l.qty * factor), // kurangi stok dalam satuan dasar
          ref: number,
          at: now.toISOString(),
          userId: input.cashierId ?? null,
        });
        return { name: si.name, qty: si.qty, price: si.price, lineTotal: si.lineTotal };
      });

      const paymentList = input.payments.map((p) => {
        db.payments.push({
          id: uid(),
          saleId: sale.id,
          method: p.method,
          amount: p.amount,
          at: now.toISOString(),
        });
        return { method: p.method, amount: p.amount };
      });

      return { ...sale, items, paymentList };
    },

    // ---- Tahan transaksi (open bill) ----
    async holdSale(input: HoldSaleInput): Promise<string> {
      if (!input.items.length) throw new Error("Keranjang kosong");
      const orderDiscount = Math.max(0, Math.round(input.orderDiscount ?? 0));
      const totals = calcTotals(input.items, orderDiscount);
      const id = uid();
      db.heldSales.push({
        id,
        label: input.label?.trim() || null,
        at: new Date().toISOString(),
        cashierId: input.cashierId ?? null,
        itemCount: input.items.reduce((s, l) => s + l.qty, 0),
        total: totals.total,
        data: JSON.stringify({
          lines: input.items,
          groupId: input.groupId,
          orderDiscount,
          note: input.note ?? null,
        }),
      });
      return id;
    },

    async listHeldSales(): Promise<HeldSaleRow[]> {
      return db.heldSales
        .slice()
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .map((h) => ({
          id: h.id,
          label: h.label,
          at: h.at,
          itemCount: h.itemCount,
          total: h.total,
        }));
    },

    async getHeldSale(id: string): Promise<HeldSaleData | null> {
      const h = db.heldSales.find((x) => x.id === id);
      if (!h) return null;
      const p = JSON.parse(h.data) as Partial<HeldSaleData>;
      return {
        groupId: p.groupId ?? "",
        orderDiscount: Math.max(0, Math.round(p.orderDiscount ?? 0)),
        note: p.note ?? null,
        lines: (p.lines ?? []) as CartLine[],
      };
    },

    async deleteHeldSale(id: string): Promise<void> {
      db.heldSales = db.heldSales.filter((x) => x.id !== id);
    },

    // ---- Riwayat & koreksi penjualan ----
    async listSales(opts): Promise<SaleListRow[]> {
      const from = opts?.fromISO ? new Date(opts.fromISO).getTime() : -Infinity;
      const to = opts?.toISO ? new Date(opts.toISO).getTime() : Infinity;
      const limit = opts?.limit ?? 100;
      const nameOf = (uidv: string | null) => db.users.find((u) => u.id === uidv)?.name ?? null;
      return db.sales
        .filter((s) => {
          if (opts?.customerId && s.customerId !== opts.customerId) return false;
          const t = new Date(s.at).getTime();
          return t >= from && t <= to;
        })
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, limit)
        .map((s) => ({
          id: s.id,
          number: s.number,
          at: s.at,
          cashierName: nameOf(s.cashierId),
          status: s.status,
          total: s.total,
          refSaleId: s.refSaleId,
        }));
    },

    async getSaleDetail(id: string): Promise<SaleDetail | null> {
      const s = db.sales.find((x) => x.id === id);
      if (!s) return null;
      const nameOf = (uidv: string | null) => db.users.find((u) => u.id === uidv)?.name ?? null;
      const refNumber = s.refSaleId
        ? db.sales.find((x) => x.id === s.refSaleId)?.number ?? null
        : null;
      const returnedBy = new Map<string, number>();
      for (const r of db.sales.filter((x) => x.refSaleId === id && x.status === "RETURNED")) {
        for (const it of db.saleItems.filter((si) => si.saleId === r.id)) {
          const k = `${it.variantId}|${it.unitName}`;
          returnedBy.set(k, (returnedBy.get(k) ?? 0) - it.qty);
        }
      }
      const items: SaleDetailItem[] = db.saleItems
        .filter((si) => si.saleId === id)
        .map((si) => ({
          id: si.id,
          productId: si.productId,
          variantId: si.variantId,
          name: si.name,
          qty: si.qty,
          price: si.price,
          cost: si.cost,
          unitName: si.unitName,
          unitFactor: si.unitFactor,
          discount: si.discount,
          lineTotal: si.lineTotal,
          returnedQty: returnedBy.get(`${si.variantId}|${si.unitName}`) ?? 0,
        }));
      const payments = db.payments
        .filter((p) => p.saleId === id)
        .map((p) => ({ method: p.method, amount: p.amount }));
      return {
        id: s.id,
        number: s.number,
        at: s.at,
        cashierId: s.cashierId,
        cashierName: nameOf(s.cashierId),
        customerName: db.customers.find((c) => c.id === s.customerId)?.name ?? null,
        status: s.status,
        subtotal: s.subtotal,
        discount: s.discount,
        tax: s.tax,
        total: s.total,
        paid: s.paid,
        change: s.change,
        note: s.note,
        refSaleId: s.refSaleId,
        refNumber,
        items,
        payments,
      };
    },

    async voidSale(id: string, reason?: string): Promise<void> {
      const s = db.sales.find((x) => x.id === id);
      if (!s) throw new Error("Transaksi tidak ditemukan");
      if (s.status !== "COMPLETED")
        throw new Error("Hanya transaksi selesai yang dapat divoid");
      if (db.sales.some((x) => x.refSaleId === id && x.status === "RETURNED"))
        throw new Error("Transaksi sudah memiliki retur; tidak dapat divoid");
      const iso = new Date().toISOString();
      for (const it of db.saleItems.filter((x) => x.saleId === id)) {
        db.movements.push({
          id: uid(),
          productId: it.productId,
          variantId: it.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "RETURN",
          qty: it.qty * (it.unitFactor || 1),
          ref: s.number,
          at: iso,
          userId: null,
        });
      }
      s.status = "VOID";
      s.note = reason ? `VOID: ${reason}` : "VOID";
    },

    async createSaleReturn(input: CreateSaleReturnInput) {
      if (!input.items.length) throw new Error("Pilih minimal satu item untuk diretur");
      const orig = db.sales.find((x) => x.id === input.originalSaleId);
      if (!orig) throw new Error("Nota asal tidak ditemukan");
      if (orig.status !== "COMPLETED")
        throw new Error("Hanya transaksi selesai yang dapat diretur");
      const origItems = db.saleItems.filter((si) => si.saleId === input.originalSaleId);
      const origMap = new Map(origItems.map((o) => [o.id, o]));
      const returnedBy = new Map<string, number>();
      for (const r of db.sales.filter(
        (x) => x.refSaleId === input.originalSaleId && x.status === "RETURNED",
      )) {
        for (const it of db.saleItems.filter((si) => si.saleId === r.id)) {
          const k = `${it.variantId}|${it.unitName}`;
          returnedBy.set(k, (returnedBy.get(k) ?? 0) - it.qty);
        }
      }

      const now = new Date();
      const iso = now.toISOString();
      const returnSaleId = uid();
      let subtotal = 0;
      let discountSum = 0;
      let refund = 0;
      const newItems: SaleItem[] = [];
      const newMovements: StockMovement[] = [];

      for (const line of input.items) {
        const oi = origMap.get(line.saleItemId);
        if (!oi) throw new Error("Item retur tidak ada pada nota asal");
        if (!Number.isFinite(line.qty) || line.qty <= 0)
          throw new Error(`Qty retur tidak valid untuk "${oi.name}"`);
        const already = returnedBy.get(`${oi.variantId}|${oi.unitName}`) ?? 0;
        const avail = oi.qty - already;
        if (line.qty > avail)
          throw new Error(`Qty retur "${oi.name}" melebihi yang tersedia (sisa ${avail})`);
        const unitNet = Math.round(oi.lineTotal / oi.qty);
        const retNet = unitNet * line.qty;
        const gross = oi.price * line.qty;
        const discPortion = Math.max(0, gross - retNet);
        newItems.push({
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
        newMovements.push({
          id: uid(),
          productId: oi.productId,
          variantId: oi.variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "RETURN",
          qty: line.qty * (oi.unitFactor || 1),
          ref: orig.number,
          at: iso,
          userId: input.cashierId ?? null,
        });
        subtotal += gross;
        discountSum += discPortion;
        refund += retNet;
      }

      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const seqToday =
        db.sales.filter((x) => new Date(x.at).getTime() >= startOfDay).length + 1;
      const number = invoiceNumber(now, seqToday);

      db.sales.push({
        id: returnSaleId,
        number,
        at: iso,
        cashierId: input.cashierId ?? null,
        status: "RETURNED",
        subtotal: -subtotal,
        discount: -discountSum,
        tax: 0,
        total: -refund,
        paid: -refund,
        change: 0,
        note: input.reason ? `Retur: ${input.reason}` : `Retur dari ${orig.number}`,
        refSaleId: input.originalSaleId,
        customerId: null,
      });
      db.saleItems.push(...newItems);
      db.movements.push(...newMovements);
      db.payments.push({
        id: uid(),
        saleId: returnSaleId,
        method: input.method,
        amount: -refund,
        at: iso,
      });
      return { id: returnSaleId, number, total: -refund };
    },
  };
}
