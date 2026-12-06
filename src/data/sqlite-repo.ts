// Repo SQLite nyata (dipakai saat berjalan di dalam Tauri). Mencerminkan perilaku
// mock, tapi data persisten di file pos.db. Skema dibuat oleh migrasi Rust
// (src-tauri/migrations/0001_init.sql) yang dijalankan tauri-plugin-sql saat load.
//
// Catatan: tidak memakai transaksi eksplisit (BEGIN/COMMIT) karena plugin memakai
// connection pool — multi-statement txn lintas-koneksi tak terjamin. Untuk satu
// toko/satu pengguna, operasi berurutan sudah memadai.

import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { consignmentNumber } from "@/domain/format";
import type { Promo, PromoKind } from "@/domain/promo";
import { buildSalesReport } from "@/domain/report";
import { hashPin, verifyPin } from "@/services/pin";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  AuditLogRow,
  ConsignmentDetail,
  ConsignmentItemRow,
  ConsignmentRow,
  Customer,
  CustomerRow,
  DeadStockRow,
  ExpenseRow,
  PayMethod,
  PayablePaymentRow,
  PayableRow,
  ReceivablePaymentRow,
  ReceivableRow,
  Permission,
  SalesReport,
  User,
} from "@/domain/types";
import type {
  AuditEntryInput,
  CreateConsignmentInput,
  NewCustomerInput,
  NewExpenseInput,
  NewPromoInput,
  PayReceivableInput,
  PaySupplierInput,
  SettleConsignmentInput,
  UpdatePromoInput,
  UpdateCustomerInput,
  NewUserInput,
  Repo,
  RoleWithPermissions,
  SaveRoleInput,
  UpdateUserInput,
} from "./repo";
import { createCatalogRepo } from "./sqlite/catalog";
import { createCashRepo } from "./sqlite/cash";
import { createInventoryRepo } from "./sqlite/inventory";
import { createPurchasingRepo } from "./sqlite/purchasing";
import { createSalesRepo } from "./sqlite/sales";
import { createSettingsRepo } from "./sqlite/settings";
import { createUnitsRepo } from "./sqlite/units";

import { DEFAULT_WAREHOUSE_ID, nowIso, uid } from "./sqlite/helpers";

export async function createSqliteRepo(): Promise<Repo> {
  const db = await Database.load("sqlite:pos.db"); // migrasi dijalankan otomatis
  await seedRbac(db);
  await seedIfEmpty(db);

  // Peta roleId → daftar permission (sekali ambil, hindari N+1).
  const permissionsByRole = async (): Promise<Map<string, string[]>> => {
    const rows = await db.select<{ roleId: string; permissionKey: string }[]>(
      "SELECT roleId, permissionKey FROM RolePermission",
    );
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const list = map.get(r.roleId) ?? [];
      list.push(r.permissionKey);
      map.set(r.roleId, list);
    }
    return map;
  };

  type UserRow = {
    id: string;
    name: string;
    username: string;
    isActive: number;
    roleId: string | null;
    roleName: string | null;
    isSuperadmin: number | null;
  };
  const toUser = (u: UserRow, permMap: Map<string, string[]>): User => ({
    id: u.id,
    name: u.name,
    username: u.username,
    isActive: !!u.isActive,
    roleId: u.roleId ?? "",
    roleName: u.roleName ?? "–",
    isSuperadmin: !!u.isSuperadmin,
    permissions: u.isSuperadmin ? [] : u.roleId ? (permMap.get(u.roleId) ?? []) : [],
  });

  return {
    // Slice per-domain (lihat data/sqlite/*). Modul yang belum dipecah masih inline.
    ...createSettingsRepo({ db }),
    ...createCatalogRepo({ db }),
    ...createUnitsRepo({ db }),
    ...createInventoryRepo({ db }),
    ...createSalesRepo({ db }),
    ...createPurchasingRepo({ db }),
    ...createCashRepo({ db }),

    // ---- Pelanggan (CRM) ----
    async listCustomers(query?: string): Promise<CustomerRow[]> {
      const args: string[] = [];
      let filter = "WHERE c.isActive = 1";
      if (query && query.trim()) {
        const q = `%${query.trim().toLowerCase()}%`;
        args.push(q, q);
        filter += " AND (lower(c.name) LIKE $1 OR lower(COALESCE(c.phone, '')) LIKE $2)";
      }
      const rows = await db.select<(Omit<CustomerRow, "isActive"> & { isActive: number })[]>(
        `SELECT c.id, c.name, c.phone, c.address, c.note, c.isActive,
                COALESCE((SELECT SUM(r.amount - r.paidAmount) FROM Receivable r
                          WHERE r.customerId = c.id AND r.status = 'OPEN'), 0) AS outstanding,
                COALESCE((SELECT SUM(s.total) FROM Sale s
                          WHERE s.customerId = c.id AND s.status IN ('COMPLETED', 'RETURNED')), 0) AS totalSpent
         FROM Customer c ${filter} ORDER BY c.name`,
        args,
      );
      return rows.map((r) => ({ ...r, isActive: !!r.isActive }));
    },

    async createCustomer(input: NewCustomerInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama pelanggan wajib diisi");
      const id = uid();
      await db.execute(
        "INSERT INTO Customer (id, name, phone, address, note, isActive, createdAt) VALUES ($1, $2, $3, $4, $5, 1, $6)",
        [id, name, input.phone?.trim() || null, input.address?.trim() || null, input.note?.trim() || null, nowIso()],
      );
      return id;
    },

    async updateCustomer(input: UpdateCustomerInput): Promise<void> {
      const sets: string[] = [];
      const args: (string | number | null)[] = [];
      const add = (col: string, val: string | number | null) => {
        args.push(val);
        sets.push(`${col} = $${args.length}`);
      };
      if (input.name !== undefined) add("name", input.name.trim());
      if (input.phone !== undefined) add("phone", input.phone?.trim() || null);
      if (input.address !== undefined) add("address", input.address?.trim() || null);
      if (input.note !== undefined) add("note", input.note?.trim() || null);
      if (input.isActive !== undefined) add("isActive", input.isActive ? 1 : 0);
      if (!sets.length) return;
      args.push(input.id);
      await db.execute(`UPDATE Customer SET ${sets.join(", ")} WHERE id = $${args.length}`, args);
    },

    async getCustomer(id: string): Promise<Customer | null> {
      const rows = await db.select<(Omit<Customer, "isActive"> & { isActive: number })[]>(
        "SELECT id, name, phone, address, note, isActive FROM Customer WHERE id = $1",
        [id],
      );
      return rows[0] ? { ...rows[0], isActive: !!rows[0].isActive } : null;
    },

    // ---- Piutang (kasbon) ----
    async listReceivables(opts): Promise<ReceivableRow[]> {
      const args: string[] = [];
      const where: string[] = [];
      if (opts?.customerId) {
        args.push(opts.customerId);
        where.push(`r.customerId = $${args.length}`);
      }
      if (opts?.status) {
        args.push(opts.status);
        where.push(`r.status = $${args.length}`);
      }
      const sql =
        `SELECT r.id, r.customerId, c.name AS customerName, r.saleId, s.number AS saleNumber,
                r.amount, r.paidAmount, (r.amount - r.paidAmount) AS remaining,
                r.status, r.createdAt, r.note
         FROM Receivable r
         LEFT JOIN Customer c ON c.id = r.customerId
         LEFT JOIN Sale s ON s.id = r.saleId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY r.createdAt DESC`;
      return db.select<ReceivableRow[]>(sql, args);
    },

    async listReceivablePayments(receivableId: string): Promise<ReceivablePaymentRow[]> {
      return db.select<ReceivablePaymentRow[]>(
        `SELECT rp.id, rp.at, rp.amount, rp.method, u.name AS userName, rp.note
         FROM ReceivablePayment rp LEFT JOIN User u ON u.id = rp.userId
         WHERE rp.receivableId = $1 ORDER BY rp.at DESC`,
        [receivableId],
      );
    },

    async payReceivable(input: PayReceivableInput): Promise<void> {
      const rows = await db.select<{ amount: number; paidAmount: number; status: string }[]>(
        "SELECT amount, paidAmount, status FROM Receivable WHERE id = $1",
        [input.receivableId],
      );
      const r = rows[0];
      if (!r) throw new Error("Piutang tidak ditemukan");
      if (r.status === "PAID") throw new Error("Piutang sudah lunas");
      const amt = Math.round(input.amount || 0);
      const remaining = r.amount - r.paidAmount;
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      if (amt > remaining)
        throw new Error(`Nominal melebihi sisa piutang (${remaining})`);
      const iso = nowIso();
      await db.execute(
        "INSERT INTO ReceivablePayment (id, receivableId, at, amount, method, userId, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [uid(), input.receivableId, iso, amt, input.method, input.userId ?? null, input.note ?? null],
      );
      const newPaid = r.paidAmount + amt;
      await db.execute(
        "UPDATE Receivable SET paidAmount = $1, status = $2 WHERE id = $3",
        [newPaid, newPaid >= r.amount ? "PAID" : "OPEN", input.receivableId],
      );
      // Pelunasan tunai saat shift terbuka → catat kas masuk agar laci konsisten.
      if (input.method === "CASH") {
        const active = await db.select<{ id: string }[]>(
          "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
        );
        if (active[0]) {
          await db.execute(
            "INSERT INTO CashMovement (id, sessionId, at, type, amount, note, userId) VALUES ($1, $2, $3, 'CASH_IN', $4, $5, $6)",
            [uid(), active[0].id, iso, amt, "Pelunasan piutang", input.userId ?? null],
          );
        }
      }
    },

    // ---- Hutang supplier (accounts payable) ----
    async listPayables(opts): Promise<PayableRow[]> {
      const args: string[] = [];
      const where: string[] = [];
      if (opts?.supplierId) {
        args.push(opts.supplierId);
        where.push(`pb.supplierId = $${args.length}`);
      }
      if (opts?.status) {
        args.push(opts.status);
        where.push(`pb.status = $${args.length}`);
      }
      const sql =
        `SELECT pb.id, pb.supplierId, s.name AS supplierName, pb.purchaseId, pu.number AS purchaseNumber,
                pb.amount, pb.paidAmount, (pb.amount - pb.paidAmount) AS remaining,
                pb.status, pb.dueDate, pb.createdAt, pb.note
         FROM Payable pb
         LEFT JOIN Supplier s ON s.id = pb.supplierId
         LEFT JOIN Purchase pu ON pu.id = pb.purchaseId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY pb.status = 'PAID', pb.dueDate IS NULL, pb.dueDate ASC, pb.createdAt DESC`;
      return db.select<PayableRow[]>(sql, args);
    },

    async listPayablePayments(payableId: string): Promise<PayablePaymentRow[]> {
      return db.select<PayablePaymentRow[]>(
        `SELECT pp.id, pp.at, pp.amount, pp.method, u.name AS userName, pp.note
         FROM PayablePayment pp LEFT JOIN User u ON u.id = pp.userId
         WHERE pp.payableId = $1 ORDER BY pp.at DESC`,
        [payableId],
      );
    },

    async paySupplier(input: PaySupplierInput): Promise<void> {
      const rows = await db.select<{ amount: number; paidAmount: number; status: string }[]>(
        "SELECT amount, paidAmount, status FROM Payable WHERE id = $1",
        [input.payableId],
      );
      const pb = rows[0];
      if (!pb) throw new Error("Hutang tidak ditemukan");
      if (pb.status === "PAID") throw new Error("Hutang sudah lunas");
      const amt = Math.round(input.amount || 0);
      const remaining = pb.amount - pb.paidAmount;
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      if (amt > remaining) throw new Error(`Nominal melebihi sisa hutang (${remaining})`);
      const iso = nowIso();
      await db.execute(
        "INSERT INTO PayablePayment (id, payableId, at, amount, method, userId, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [uid(), input.payableId, iso, amt, input.method, input.userId ?? null, input.note ?? null],
      );
      const newPaid = pb.paidAmount + amt;
      await db.execute(
        "UPDATE Payable SET paidAmount = $1, status = $2 WHERE id = $3",
        [newPaid, newPaid >= pb.amount ? "PAID" : "OPEN", input.payableId],
      );
    },

    // ---- Jejak audit & persetujuan manajer ----
    async logAudit(entry: AuditEntryInput): Promise<void> {
      await db.execute(
        `INSERT INTO AuditLog (id, at, userId, userName, action, detail, refType, refId, approvedBy)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          uid(),
          nowIso(),
          entry.userId ?? null,
          entry.userName ?? null,
          entry.action,
          entry.detail ?? null,
          entry.refType ?? null,
          entry.refId ?? null,
          entry.approvedBy ?? null,
        ],
      );
    },

    async listAuditLogs(opts): Promise<AuditLogRow[]> {
      const args: (string | number)[] = [];
      const where: string[] = [];
      if (opts?.action) {
        args.push(opts.action);
        where.push(`action = $${args.length}`);
      }
      if (opts?.fromISO) {
        args.push(opts.fromISO);
        where.push(`at >= $${args.length}`);
      }
      if (opts?.toISO) {
        args.push(opts.toISO);
        where.push(`at <= $${args.length}`);
      }
      args.push(Math.max(1, Math.round(opts?.limit ?? 200)));
      const sql =
        `SELECT id, at, userId, userName, action, detail, refType, refId, approvedBy
         FROM AuditLog` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY at DESC LIMIT $${args.length}`;
      return db.select<AuditLogRow[]>(sql, args);
    },

    async verifyManagerPin(pin: string): Promise<{ id: string; name: string } | null> {
      const permMap = await permissionsByRole();
      const rows = await db.select<
        { id: string; name: string; pinHash: string; roleId: string | null; isSuperadmin: number }[]
      >(
        `SELECT u.id, u.name, u.pinHash, u.roleId, r.isSuperadmin AS isSuperadmin
         FROM User u LEFT JOIN Role r ON r.id = u.roleId
         WHERE u.isActive = 1`,
      );
      for (const u of rows) {
        const isManager =
          !!u.isSuperadmin || (u.roleId ? (permMap.get(u.roleId) ?? []).includes("pengaturan.manage") : false);
        if (!isManager) continue;
        if (await verifyPin(pin, u.pinHash)) return { id: u.id, name: u.name };
      }
      return null;
    },

    // ---- Konsinyasi / titip jual ----
    async listConsignments(opts): Promise<ConsignmentRow[]> {
      const args: string[] = [];
      let where = "";
      if (opts?.status) {
        args.push(opts.status);
        where = ` WHERE c.status = $${args.length}`;
      }
      return db.select<ConsignmentRow[]>(
        `SELECT c.id, c.number, c.at, s.name AS supplierName, c.status,
                (SELECT COUNT(*) FROM ConsignmentItem i WHERE i.consignmentId = c.id) AS itemCount,
                (SELECT COALESCE(SUM(i.qty), 0) FROM ConsignmentItem i WHERE i.consignmentId = c.id) AS totalQty,
                (SELECT COALESCE(SUM(i.qty * i.unitPrice), 0) FROM ConsignmentItem i WHERE i.consignmentId = c.id) AS estValue
         FROM Consignment c
         LEFT JOIN Supplier s ON s.id = c.supplierId${where}
         ORDER BY c.at DESC`,
        args,
      );
    },

    async getConsignment(id: string): Promise<ConsignmentDetail | null> {
      const h = await db.select<Omit<ConsignmentDetail, "items">[]>(
        `SELECT c.id, c.number, c.at, c.supplierId, s.name AS supplierName, c.status, c.note
         FROM Consignment c LEFT JOIN Supplier s ON s.id = c.supplierId WHERE c.id = $1`,
        [id],
      );
      if (!h[0]) return null;
      const items = await db.select<ConsignmentItemRow[]>(
        `SELECT id, variantId, name, qty, unitPrice, qtyReturned, qtySold
         FROM ConsignmentItem WHERE consignmentId = $1`,
        [id],
      );
      return { ...h[0], items };
    },

    async createConsignment(input: CreateConsignmentInput): Promise<{ id: string; number: string }> {
      const lines = input.items;
      if (!input.supplierId) throw new Error("Pilih consignor (pemilik barang)");
      if (!lines.length) throw new Error("Belum ada barang dititipkan");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0) throw new Error("Jumlah titip harus lebih dari 0");
        if (!Number.isFinite(l.unitPrice) || l.unitPrice < 0) throw new Error("Harga titip tidak valid");
      }
      const variantIds = [...new Set(lines.map((l) => l.variantId))];
      const ph = variantIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await db.select<
        { id: string; productId: string; productName: string; variantName: string; costPrice: number; stock: number }[]
      >(
        `SELECT v.id, v.productId, p.name AS productName, v.name AS variantName,
                v.costPrice, COALESCE(SUM(m.qty), 0) AS stock
         FROM ProductVariant v JOIN Product p ON p.id = v.productId
         LEFT JOIN StockMovement m ON m.variantId = v.id
         WHERE v.id IN (${ph}) GROUP BY v.id, v.productId, p.name, v.name, v.costPrice`,
        variantIds,
      );
      const info = new Map(rows.map((r) => [r.id, r]));
      const running = new Map<string, { stock: number; cost: number; productId: string; name: string }>();
      for (const vid of variantIds) {
        const r = info.get(vid);
        if (!r) throw new Error("Varian tidak ditemukan");
        const name =
          r.variantName && r.variantName !== "Default" ? `${r.productName} – ${r.variantName}` : r.productName;
        running.set(vid, { stock: r.stock, cost: r.costPrice, productId: r.productId, name });
      }

      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const cnt = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM Consignment WHERE at >= $1",
        [startOfDay],
      );
      const number = consignmentNumber(now, (cnt[0]?.c ?? 0) + 1);
      const consignmentId = uid();
      const userId = input.userId ?? null;
      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;

      const itemRows: Record<string, unknown>[] = [];
      const movementRows: Record<string, unknown>[] = [];
      for (const l of lines) {
        const run = running.get(l.variantId)!;
        const newStock = run.stock + l.qty;
        // Moving average: barang titipan masuk inventori senilai harga titip.
        const newCost = newStock > 0 ? Math.round((run.stock * run.cost + l.qty * l.unitPrice) / newStock) : run.cost;
        run.stock = newStock;
        run.cost = newCost;
        itemRows.push({
          id: uid(),
          consignmentId,
          productId: run.productId,
          variantId: l.variantId,
          name: run.name,
          qty: l.qty,
          unitPrice: l.unitPrice,
        });
        movementRows.push({
          id: uid(),
          productId: run.productId,
          variantId: l.variantId,
          warehouseId,
          qty: l.qty,
          ref: number,
          at: iso,
          userId,
        });
      }
      const variantCosts = [...running.entries()].map(([variantId, r]) => ({ variantId, costPrice: r.cost }));

      await invoke("create_consignment_tx", {
        payload: {
          consignment: {
            id: consignmentId,
            number,
            supplierId: input.supplierId,
            warehouseId,
            at: iso,
            note: input.note ?? null,
            userId,
          },
          items: itemRows,
          movements: movementRows,
          variantCosts,
        },
      });
      return { id: consignmentId, number };
    },

    async settleConsignment(input: SettleConsignmentInput): Promise<void> {
      const head = await db.select<
        { supplierId: string | null; warehouseId: string | null; number: string; status: string }[]
      >("SELECT supplierId, warehouseId, number, status FROM Consignment WHERE id = $1", [input.id]);
      if (!head[0]) throw new Error("Konsinyasi tidak ditemukan");
      if (head[0].status !== "OPEN") throw new Error("Konsinyasi sudah diselesaikan");
      const items = await db.select<
        { id: string; productId: string; variantId: string; qty: number; unitPrice: number }[]
      >("SELECT id, productId, variantId, qty, unitPrice FROM ConsignmentItem WHERE consignmentId = $1", [input.id]);

      const warehouseId = head[0].warehouseId ?? DEFAULT_WAREHOUSE_ID;
      const retMap = new Map(input.returns.map((r) => [r.itemId, Math.max(0, Math.round(r.returnedQty))]));
      const iso = nowIso();
      const userId = input.userId ?? null;

      const itemUpdates: { itemId: string; qtyReturned: number; qtySold: number }[] = [];
      const returns: Record<string, unknown>[] = [];
      let soldAmount = 0;
      for (const it of items) {
        const returnedQty = Math.min(retMap.get(it.id) ?? 0, it.qty);
        const soldQty = it.qty - returnedQty;
        itemUpdates.push({ itemId: it.id, qtyReturned: returnedQty, qtySold: soldQty });
        soldAmount += soldQty * it.unitPrice;
        if (returnedQty > 0) {
          returns.push({
            id: uid(),
            productId: it.productId,
            variantId: it.variantId,
            warehouseId,
            qty: -returnedQty,
            ref: head[0].number,
            at: iso,
            userId,
          });
        }
      }
      if (soldAmount > 0 && !head[0].supplierId)
        throw new Error("Konsinyasi tanpa consignor tidak bisa menagih penjualan");
      const payable =
        soldAmount > 0 && head[0].supplierId
          ? {
              id: uid(),
              supplierId: head[0].supplierId,
              amount: soldAmount,
              dueDate: input.dueDate ?? null,
              createdAt: iso,
              note: `Konsinyasi ${head[0].number}`,
            }
          : null;

      await invoke("settle_consignment_tx", {
        payload: { consignmentId: input.id, itemUpdates, returns, payable },
      });
    },

    // ---- Promo (diskon otomatis & voucher) ----
    async listPromos(opts): Promise<Promo[]> {
      type PromoDbRow = {
        id: string;
        name: string;
        kind: PromoKind;
        value: number;
        minSpend: number;
        maxDiscount: number;
        code: string | null;
        startDate: string | null;
        endDate: string | null;
        daysOfWeek: string | null;
        startTime: string | null;
        endTime: string | null;
        priority: number;
        isActive: number;
        createdAt: string;
        buyVariantId: string | null;
        buyQty: number;
        getVariantId: string | null;
        getQty: number;
        getDiscountPct: number;
      };
      const rows = await db.select<PromoDbRow[]>(
        `SELECT id, name, kind, value, minSpend, maxDiscount, code, startDate, endDate,
                daysOfWeek, startTime, endTime, priority, isActive, createdAt,
                buyVariantId, buyQty, getVariantId, getQty, getDiscountPct
         FROM Promo${opts?.activeOnly ? " WHERE isActive = 1" : ""}
         ORDER BY priority DESC, createdAt DESC`,
      );
      return rows.map((r) => ({
        ...r,
        isActive: !!r.isActive,
        daysOfWeek: r.daysOfWeek
          ? r.daysOfWeek.split(",").map(Number).filter((n) => !Number.isNaN(n))
          : [],
      }));
    },

    async createPromo(input: NewPromoInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama promo wajib diisi");
      if (input.kind === "BUY_X_GET_Y") {
        if (!input.buyVariantId || !input.getVariantId)
          throw new Error("Pilih barang beli & barang hadiah untuk promo BXGY");
        if (!(input.buyQty && input.buyQty > 0) || !(input.getQty && input.getQty > 0))
          throw new Error("Jumlah beli & hadiah BXGY harus lebih dari nol");
      } else if (!(input.value > 0)) {
        throw new Error("Nilai promo harus lebih dari nol");
      }
      const id = uid();
      await db.execute(
        `INSERT INTO Promo (id, name, kind, value, minSpend, maxDiscount, code, startDate, endDate,
                            daysOfWeek, startTime, endTime, priority, isActive, createdAt,
                            buyVariantId, buyQty, getVariantId, getQty, getDiscountPct)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
                 $16, $17, $18, $19, $20)`,
        [
          id,
          name,
          input.kind,
          Math.round(input.value || 0),
          Math.max(0, Math.round(input.minSpend ?? 0)),
          Math.max(0, Math.round(input.maxDiscount ?? 0)),
          input.code?.trim() || null,
          input.startDate || null,
          input.endDate || null,
          (input.daysOfWeek ?? []).join(","),
          input.startTime || null,
          input.endTime || null,
          Math.round(input.priority ?? 0),
          input.isActive === false ? 0 : 1,
          nowIso(),
          input.buyVariantId || null,
          Math.max(0, Math.round(input.buyQty ?? 0)),
          input.getVariantId || null,
          Math.max(0, Math.round(input.getQty ?? 0)),
          Math.max(0, Math.min(100, Math.round(input.getDiscountPct ?? 0))),
        ],
      );
      return id;
    },

    async updatePromo(input: UpdatePromoInput): Promise<void> {
      const sets: string[] = [];
      const args: (string | number | null)[] = [];
      const add = (col: string, val: string | number | null) => {
        args.push(val);
        sets.push(`${col} = $${args.length}`);
      };
      if (input.name !== undefined) add("name", input.name.trim());
      if (input.kind !== undefined) add("kind", input.kind);
      if (input.value !== undefined) add("value", Math.round(input.value));
      if (input.minSpend !== undefined) add("minSpend", Math.max(0, Math.round(input.minSpend)));
      if (input.maxDiscount !== undefined) add("maxDiscount", Math.max(0, Math.round(input.maxDiscount)));
      if (input.code !== undefined) add("code", input.code?.trim() || null);
      if (input.startDate !== undefined) add("startDate", input.startDate || null);
      if (input.endDate !== undefined) add("endDate", input.endDate || null);
      if (input.daysOfWeek !== undefined) add("daysOfWeek", input.daysOfWeek.join(","));
      if (input.startTime !== undefined) add("startTime", input.startTime || null);
      if (input.endTime !== undefined) add("endTime", input.endTime || null);
      if (input.priority !== undefined) add("priority", Math.round(input.priority));
      if (input.isActive !== undefined) add("isActive", input.isActive ? 1 : 0);
      if (input.buyVariantId !== undefined) add("buyVariantId", input.buyVariantId || null);
      if (input.buyQty !== undefined) add("buyQty", Math.max(0, Math.round(input.buyQty)));
      if (input.getVariantId !== undefined) add("getVariantId", input.getVariantId || null);
      if (input.getQty !== undefined) add("getQty", Math.max(0, Math.round(input.getQty)));
      if (input.getDiscountPct !== undefined)
        add("getDiscountPct", Math.max(0, Math.min(100, Math.round(input.getDiscountPct))));
      if (!sets.length) return;
      args.push(input.id);
      await db.execute(`UPDATE Promo SET ${sets.join(", ")} WHERE id = $${args.length}`, args);
    },

    async deletePromo(id: string): Promise<void> {
      await db.execute("DELETE FROM Promo WHERE id = $1", [id]);
    },

    // ---- Stok mati (slow-moving) ----
    async listDeadStock(opts): Promise<DeadStockRow[]> {
      const days = Math.max(1, Math.round(opts?.days ?? 60));
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const rows = await db.select<
        {
          variantId: string;
          productName: string;
          variantName: string | null;
          sku: string | null;
          categoryName: string | null;
          unit: string;
          costPrice: number;
          stock: number;
          lastSoldAt: string | null;
        }[]
      >(
        `SELECT v.id AS variantId, p.name AS productName, v.name AS variantName, v.sku,
                c.name AS categoryName, p.unit AS unit, v.costPrice,
                COALESCE((SELECT SUM(m.qty) FROM StockMovement m WHERE m.variantId = v.id), 0) AS stock,
                (SELECT MAX(s.at) FROM SaleItem si JOIN Sale s ON s.id = si.saleId
                   WHERE si.variantId = v.id AND s.status IN ('COMPLETED', 'RETURNED')) AS lastSoldAt
         FROM ProductVariant v
         JOIN Product p ON p.id = v.productId
         LEFT JOIN Category c ON c.id = p.categoryId
         WHERE v.isActive = 1 AND p.isActive = 1`,
      );
      const now = Date.now();
      return rows
        .filter((r) => r.stock > 0 && (r.lastSoldAt == null || r.lastSoldAt < cutoff))
        .map((r) => ({
          variantId: r.variantId,
          productName: r.productName,
          variantName: r.variantName && r.variantName !== "Default" ? r.variantName : null,
          sku: r.sku,
          categoryName: r.categoryName,
          unit: r.unit,
          stock: r.stock,
          costPrice: r.costPrice,
          stockValue: r.stock * r.costPrice,
          lastSoldAt: r.lastSoldAt,
          daysSinceSold: r.lastSoldAt
            ? Math.floor((now - new Date(r.lastSoldAt).getTime()) / 86_400_000)
            : null,
        }))
        .sort(
          (a, b) =>
            (b.daysSinceSold ?? Infinity) - (a.daysSinceSold ?? Infinity) ||
            b.stockValue - a.stockValue,
        );
    },

    // ---- Pengeluaran operasional ----
    async listExpenses(opts): Promise<ExpenseRow[]> {
      const args: (string | number)[] = [];
      const where: string[] = [];
      if (opts?.fromISO) {
        args.push(opts.fromISO);
        where.push(`e.at >= $${args.length}`);
      }
      if (opts?.toISO) {
        args.push(opts.toISO);
        where.push(`e.at <= $${args.length}`);
      }
      args.push(opts?.limit ?? 200);
      const sql =
        `SELECT e.id, e.at, e.category, e.amount, e.note, u.name AS userName
         FROM Expense e LEFT JOIN User u ON u.id = e.userId` +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        ` ORDER BY e.at DESC LIMIT $${args.length}`;
      return db.select<ExpenseRow[]>(sql, args);
    },

    async createExpense(input: NewExpenseInput): Promise<string> {
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal pengeluaran harus lebih dari nol");
      const id = uid();
      await db.execute(
        "INSERT INTO Expense (id, at, category, amount, note, userId) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, input.at ?? nowIso(), input.category?.trim() || null, amt, input.note?.trim() || null, input.userId ?? null],
      );
      return id;
    },

    async deleteExpense(id: string): Promise<void> {
      await db.execute("DELETE FROM Expense WHERE id = $1", [id]);
    },

    async expensesTotal(fromISO: string, toISO: string): Promise<number> {
      const rows = await db.select<{ total: number }[]>(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM Expense WHERE at >= $1 AND at <= $2",
        [fromISO, toISO],
      );
      return rows[0]?.total ?? 0;
    },

    async getSalesReport(fromISO: string, toISO: string): Promise<SalesReport> {
      const sales = await db.select<{ number: string; at: string; total: number }[]>(
        "SELECT number, at, total FROM Sale WHERE at >= $1 AND at <= $2 AND status IN ('COMPLETED', 'RETURNED') ORDER BY at",
        [fromISO, toISO],
      );
      const items = await db.select<
        {
          productId: string;
          name: string;
          qty: number;
          price: number;
          cost: number;
          unitFactor: number;
          lineTotal: number;
        }[]
      >(
        `SELECT si.productId, si.name, si.qty, si.price, si.cost, si.unitFactor, si.lineTotal
         FROM SaleItem si JOIN Sale s ON s.id = si.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status IN ('COMPLETED', 'RETURNED')`,
        [fromISO, toISO],
      );
      const pays = await db.select<{ method: PayMethod; amount: number }[]>(
        `SELECT p.method, p.amount FROM Payment p JOIN Sale s ON s.id = p.saleId
         WHERE s.at >= $1 AND s.at <= $2 AND s.status IN ('COMPLETED', 'RETURNED')`,
        [fromISO, toISO],
      );
      // HPP sudah di-snapshot di SaleItem.cost → tak perlu query harga beli terkini.
      return buildSalesReport(fromISO, toISO, sales, items, pays);
    },

    async listUsers(): Promise<User[]> {
      const rows = await db.select<UserRow[]>(
        `SELECT u.id, u.name, u.username, u.isActive, u.roleId,
                r.name AS roleName, r.isSuperadmin AS isSuperadmin
         FROM User u LEFT JOIN Role r ON r.id = u.roleId
         ORDER BY u.name`,
      );
      const permMap = await permissionsByRole();
      return rows.map((u) => toUser(u, permMap));
    },

    async login(username: string, pin: string): Promise<User | null> {
      const rows = await db.select<(UserRow & { pinHash: string })[]>(
        `SELECT u.id, u.name, u.username, u.isActive, u.pinHash, u.roleId,
                r.name AS roleName, r.isSuperadmin AS isSuperadmin
         FROM User u LEFT JOIN Role r ON r.id = u.roleId
         WHERE lower(u.username) = lower($1) AND u.isActive = 1 LIMIT 1`,
        [username.trim()],
      );
      const u = rows[0];
      if (!u) return null;
      if (!(await verifyPin(pin, u.pinHash))) return null;
      const permMap = await permissionsByRole();
      return toUser(u, permMap);
    },

    async listPermissions(): Promise<Permission[]> {
      return PERMISSIONS;
    },

    async listRoles(): Promise<RoleWithPermissions[]> {
      const roles = await db.select<
        { id: string; name: string; isSuperadmin: number; isSystem: number }[]
      >("SELECT id, name, isSuperadmin, isSystem FROM Role ORDER BY isSystem DESC, name");
      const permMap = await permissionsByRole();
      return roles.map((r) => ({
        id: r.id,
        name: r.name,
        isSuperadmin: !!r.isSuperadmin,
        isSystem: !!r.isSystem,
        permissions: permMap.get(r.id) ?? [],
      }));
    },

    async createRole(input: SaveRoleInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE lower(name) = lower($1)",
        [name],
      );
      if (dup[0]) throw new Error(`Peran "${name}" sudah ada`);
      const id = uid();
      await db.execute(
        "INSERT INTO Role (id, name, isSuperadmin, isSystem, createdAt) VALUES ($1, $2, 0, 0, $3)",
        [id, name, nowIso()],
      );
      for (const key of input.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [id, key],
        );
      }
      return id;
    },

    async updateRole(id: string, input: SaveRoleInput): Promise<void> {
      const rows = await db.select<{ isSuperadmin: number; isSystem: number }[]>(
        "SELECT isSuperadmin, isSystem FROM Role WHERE id = $1",
        [id],
      );
      const role = rows[0];
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSuperadmin) throw new Error("Peran Superadmin tidak dapat diubah");
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE lower(name) = lower($1) AND id != $2",
        [name, id],
      );
      if (dup[0]) throw new Error(`Peran "${name}" sudah ada`);
      if (!role.isSystem) {
        await db.execute("UPDATE Role SET name = $1 WHERE id = $2", [name, id]);
      }
      await db.execute("DELETE FROM RolePermission WHERE roleId = $1", [id]);
      for (const key of input.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [id, key],
        );
      }
    },

    async deleteRole(id: string): Promise<void> {
      const rows = await db.select<{ isSystem: number }[]>(
        "SELECT isSystem FROM Role WHERE id = $1",
        [id],
      );
      const role = rows[0];
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSystem) throw new Error("Peran bawaan tidak dapat dihapus");
      const inUse = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM User WHERE roleId = $1",
        [id],
      );
      if ((inUse[0]?.c ?? 0) > 0)
        throw new Error("Masih ada pengguna dengan peran ini");
      await db.execute("DELETE FROM Role WHERE id = $1", [id]);
    },

    async createUser(input: NewUserInput): Promise<string> {
      const name = input.name.trim();
      const username = input.username.trim().toLowerCase();
      if (!name || !username) throw new Error("Nama & username wajib diisi");
      if (!input.pin.trim()) throw new Error("PIN wajib diisi");
      const dup = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE lower(username) = lower($1)",
        [username],
      );
      if (dup[0]) throw new Error(`Username "${username}" sudah dipakai`);
      const roleExists = await db.select<{ id: string }[]>(
        "SELECT id FROM Role WHERE id = $1",
        [input.roleId],
      );
      if (!roleExists[0]) throw new Error("Peran tidak valid");
      const id = uid();
      const hash = await hashPin(input.pin.trim());
      await db.execute(
        "INSERT INTO User (id, name, username, pinHash, role, roleId, isActive, createdAt) VALUES ($1, $2, $3, $4, 'CASHIER', $5, 1, $6)",
        [id, name, username, hash, input.roleId, nowIso()],
      );
      return id;
    },

    async updateUser(input: UpdateUserInput): Promise<void> {
      const rows = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE id = $1",
        [input.id],
      );
      if (!rows[0]) throw new Error("Pengguna tidak ditemukan");
      if (input.name !== undefined && input.name.trim())
        await db.execute("UPDATE User SET name = $1 WHERE id = $2", [
          input.name.trim(),
          input.id,
        ]);
      if (input.roleId !== undefined) {
        const roleExists = await db.select<{ id: string }[]>(
          "SELECT id FROM Role WHERE id = $1",
          [input.roleId],
        );
        if (!roleExists[0]) throw new Error("Peran tidak valid");
        await db.execute("UPDATE User SET roleId = $1 WHERE id = $2", [
          input.roleId,
          input.id,
        ]);
      }
      if (input.isActive !== undefined)
        await db.execute("UPDATE User SET isActive = $1 WHERE id = $2", [
          input.isActive ? 1 : 0,
          input.id,
        ]);
      if (input.pin !== undefined && input.pin.trim()) {
        const hash = await hashPin(input.pin.trim());
        await db.execute("UPDATE User SET pinHash = $1 WHERE id = $2", [
          hash,
          input.id,
        ]);
      }
    },
  };
}

// ---- Seed sekali (bila tabel kosong) dari sumber yang sama dengan mock ----

async function seedIfEmpty(db: Database): Promise<void> {
  const prod = await db.select<{ c: number }[]>("SELECT COUNT(*) AS c FROM Product");
  if ((prod[0]?.c ?? 0) === 0) {
    for (const [catName, list] of Object.entries(SEED_CATALOG)) {
      const catId = uid();
      await db.execute("INSERT INTO Category (id, name, createdAt) VALUES ($1, $2, $3)", [
        catId,
        catName,
        nowIso(),
      ]);
      for (const p of list) {
        const pid = uid();
        const ts = nowIso();
        await db.execute(
          `INSERT INTO Product (id, name, sku, categoryId, unit, costPrice, sellPrice, taxRate, isActive, createdAt, updatedAt)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
          [pid, p.name, p.sku, catId, p.unit ?? "pcs", p.cost, p.sell, p.taxRate ?? 0, ts, ts],
        );
        // Varian default per produk (fondasi P1) — dibuat sebelum barcode.
        const vid = uid();
        await db.execute(
          `INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, createdAt)
           VALUES ($1, $2, 'Default', $3, $4, $5, $6, 1, $7)`,
          [vid, pid, p.sku, p.cost, p.sell, p.taxRate ?? 0, ts],
        );
        await db.execute(
          "INSERT INTO Barcode (id, code, productId, variantId) VALUES ($1, $2, $3, $4)",
          [uid(), p.barcode, pid, vid],
        );
        if (p.stock > 0) {
          await db.execute(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at) VALUES ($1, $2, $3, $4, 'OPNAME', $5, 'SEED-STOK-AWAL', $6)",
            [uid(), pid, vid, DEFAULT_WAREHOUSE_ID, p.stock, nowIso()],
          );
        }
      }
    }
  }

  const store = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM Setting WHERE key = 'store'",
  );
  if ((store[0]?.c ?? 0) === 0) {
    await db.execute("INSERT INTO Setting (key, value) VALUES ('store', $1)", [
      JSON.stringify(SEED_STORE),
    ]);
  }

}

// ---- Seed RBAC: katalog permission, peran bawaan, backfill roleId, pengguna ----

async function seedRbac(db: Database): Promise<void> {
  // 1) Katalog permission (upsert agar label/module selalu sinkron dengan kode)
  for (const p of PERMISSIONS) {
    await db.execute(
      "INSERT INTO Permission (key, label, module) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET label = $4, module = $5",
      [p.key, p.label, p.module, p.label, p.module],
    );
  }

  // 2) Peran bawaan (insert bila belum ada; permission default hanya saat baru dibuat
  //    agar penyesuaian superadmin tidak tertimpa saat restart)
  for (const r of DEFAULT_ROLES) {
    const existing = await db.select<{ id: string }[]>(
      "SELECT id FROM Role WHERE name = $1",
      [r.name],
    );
    if (!existing[0]) {
      const roleId = uid();
      await db.execute(
        "INSERT INTO Role (id, name, isSuperadmin, isSystem, createdAt) VALUES ($1, $2, $3, 1, $4)",
        [roleId, r.name, r.isSuperadmin ? 1 : 0, nowIso()],
      );
      for (const key of r.permissions) {
        await db.execute(
          "INSERT OR IGNORE INTO RolePermission (roleId, permissionKey) VALUES ($1, $2)",
          [roleId, key],
        );
      }
    }
  }

  const roleRows = await db.select<{ id: string; name: string }[]>(
    "SELECT id, name FROM Role",
  );
  const roleIdByName = new Map(roleRows.map((r) => [r.name, r.id]));
  const legacyMap: Record<string, string> = {
    OWNER: "Owner",
    ADMIN: "Admin",
    CASHIER: "Kasir",
  };

  // 3) Backfill roleId pengguna lama dari kolom `role` string
  const noRole = await db.select<{ id: string; role: string }[]>(
    "SELECT id, role FROM User WHERE roleId IS NULL",
  );
  for (const u of noRole) {
    const rid = roleIdByName.get(legacyMap[u.role] ?? "Kasir");
    if (rid) await db.execute("UPDATE User SET roleId = $1 WHERE id = $2", [rid, u.id]);
  }

  // 4) Seed pengguna
  const insertUser = async (
    name: string,
    username: string,
    pin: string,
    roleId: string,
  ) => {
    const hash = await hashPin(pin);
    await db.execute(
      "INSERT INTO User (id, name, username, pinHash, role, roleId, isActive, createdAt) VALUES ($1, $2, $3, $4, 'CASHIER', $5, 1, $6)",
      [uid(), name, username, hash, roleId, nowIso()],
    );
  };

  const count = await db.select<{ c: number }[]>("SELECT COUNT(*) AS c FROM User");
  if ((count[0]?.c ?? 0) === 0) {
    // Instalasi baru → seed semua pengguna demo
    for (const u of DEMO_USERS) {
      const roleId = roleIdByName.get(u.roleName);
      if (roleId) await insertUser(u.name, u.username, u.pin, roleId);
    }
  } else {
    // Instalasi lama → pastikan minimal 1 superadmin aktif tersedia
    const superRoleId = roleIdByName.get("Superadmin");
    const sa = DEMO_USERS.find((u) => u.roleName === "Superadmin");
    if (superRoleId && sa) {
      const hasSuper = await db.select<{ c: number }[]>(
        "SELECT COUNT(*) AS c FROM User WHERE roleId = $1 AND isActive = 1",
        [superRoleId],
      );
      const exists = await db.select<{ id: string }[]>(
        "SELECT id FROM User WHERE lower(username) = lower($1)",
        [sa.username],
      );
      if ((hasSuper[0]?.c ?? 0) === 0 && !exists[0]) {
        await insertUser(sa.name, sa.username, sa.pin, superRoleId);
      }
    }
  }
}
