import { invoke } from "@tauri-apps/api/core";
import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import { invoiceNumber } from "@/domain/format";
import type {
  HeldSaleRow,
  PayMethod,
  SaleDetail,
  SaleDetailItem,
  SaleListRow,
} from "@/domain/types";
import type {
  CreateSaleInput,
  CreateSaleReturnInput,
  HeldSaleData,
  HoldSaleInput,
  Repo,
  SaleWithItems,
} from "../repo";
import type { SqliteContext } from "./context";
import { DEFAULT_WAREHOUSE_ID, nowIso, uid } from "./helpers";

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
export function createSalesRepo({ db }: SqliteContext): SalesSlice {
  return {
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

      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;
      // HPP (snapshot) + stok tersedia PER VARIAN di gudang aktif — 1 query.
      const ids = [...need.keys()];
      const ph = ids.map((_, i) => `$${i + 2}`).join(", ");
      const infoRows = await db.select<
        { id: string; productId: string; costPrice: number; stock: number }[]
      >(
        `SELECT v.id, v.productId, v.costPrice, COALESCE(SUM(m.qty), 0) AS stock
         FROM ProductVariant v
         LEFT JOIN StockMovement m ON m.variantId = v.id AND m.warehouseId = $1
         WHERE v.id IN (${ph})
         GROUP BY v.id, v.productId, v.costPrice`,
        [warehouseId, ...ids],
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
          warehouseId,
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
      const orderDiscount = Math.max(0, Math.round(input.orderDiscount ?? 0));
      const totals = calcTotals(input.items, orderDiscount);
      const id = uid();
      const itemCount = input.items.reduce((s, l) => s + l.qty, 0);
      const data = JSON.stringify({
        lines: input.items,
        groupId: input.groupId,
        orderDiscount,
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
        orderDiscount: Math.max(0, Math.round(parsed.orderDiscount ?? 0)),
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
  };
}
