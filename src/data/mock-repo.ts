// Repo in-memory untuk dev di browser (sebelum shell Tauri + SQLite ada).
// Perilakunya menyamai server actions versi lama: total dihitung ulang di sini,
// stok dilacak lewat ledger StockMovement, nama/harga di-snapshot di SaleItem.
// Data TIDAK persisten (hilang saat refresh) — hanya untuk mencoba UI.

import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import type { Promo } from "@/domain/promo";
import { consignmentNumber, invoiceNumber } from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  AuditLogRow,
  Barcode,
  Category,
  ConsignmentDetail,
  ConsignmentItemRow,
  ConsignmentRow,
  ConsignmentStatus,
  Customer,
  CustomerGroup,
  CustomerRow,
  DeadStockRow,
  ExpenseRow,
  HeldSaleRow,
  PayMethod,
  Payment,
  PayablePaymentRow,
  PayableRow,
  PayableStatus,
  ReceivablePaymentRow,
  ReceivableRow,
  ReceivableStatus,
  Permission,
  PrinterConfig,
  PrintPrefs,
  ShiftPrefs,
  TaxPrefs,
  Product,
  ProductVariant,
  Role,
  PurchaseOrderStatus,
  ReceiptConfig,
  Sale,
  SaleItem,
  SalesReport,
  StockMovement,
  StoreInfo,
  Supplier,
  User,
  VariantRow,
  Warehouse,
} from "@/domain/types";
import {
  mergePrintPrefs,
  mergeReceiptConfig,
  mergeShiftPrefs,
  mergeTaxPrefs,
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
import { createMockCatalogRepo } from "./mock/catalog";
import { createMockCashRepo } from "./mock/cash";
import { DEFAULT_WAREHOUSE_ID, uid } from "./mock/helpers";
import { createMockInventoryRepo } from "./mock/inventory";
import { createMockPurchasingRepo } from "./mock/purchasing";
import { createMockSalesRepo } from "./mock/sales";
import { createMockSettingsRepo } from "./mock/settings";
import { createMockUnitsRepo } from "./mock/units";

// Data internal mock (PIN mentah — HANYA dev browser; SQLite pakai hash PBKDF2).
interface MockRole extends Role {
  permissions: string[];
}
interface MockUser {
  id: string;
  name: string;
  username: string;
  isActive: boolean;
  roleId: string;
  pin: string;
}

interface MockUnit {
  id: string;
  productId: string;
  name: string;
  factor: number;
  isBase: boolean;
  isActive: boolean;
}

interface MockPurchase {
  id: string;
  number: string;
  supplierId: string | null;
  at: string;
  total: number;
  note: string | null;
  userId: string | null;
  poId: string | null;
}

interface MockPurchaseOrder {
  id: string;
  number: string;
  supplierId: string | null;
  at: string;
  status: PurchaseOrderStatus;
  total: number;
  note: string | null;
  userId: string | null;
}

interface MockPurchaseOrderItem {
  id: string;
  poId: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitName: string;
  unitFactor: number;
  unitCost: number;
  lineTotal: number;
}

interface MockPurchaseReturn {
  id: string;
  number: string;
  supplierId: string | null;
  at: string;
  total: number;
  note: string | null;
  userId: string | null;
}

interface MockPurchaseReturnItem {
  id: string;
  returnId: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitName: string;
  unitFactor: number;
  unitCost: number;
  lineTotal: number;
  avgCostAfter: number;
}

interface MockPurchaseItem {
  id: string;
  purchaseId: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitName: string;
  unitFactor: number;
  unitCost: number;
  lineTotal: number;
  avgCostAfter: number;
}

interface MockVariantPrice {
  id: string;
  variantId: string;
  groupId: string;
  unitName: string;
  minQty: number;
  price: number;
}

interface MockBatch {
  id: string;
  variantId: string;
  batchNo: string | null;
  expiryDate: string | null;
  qty: number;
  note: string | null;
  createdAt: string;
}

interface MockOpname {
  id: string;
  number: string;
  at: string;
  note: string | null;
  userId: string | null;
}

interface MockOpnameItem {
  id: string;
  opnameId: string;
  productId: string;
  variantId: string;
  name: string;
  unitName: string;
  systemQty: number;
  countedQty: number;
  diff: number;
}

interface MockTransfer {
  id: string;
  number: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  at: string;
  note: string | null;
  userId: string | null;
}

interface MockTransferItem {
  id: string;
  transferId: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitName: string;
  unitFactor: number;
  baseQty: number;
}

const DEFAULT_GROUP_ID = "grp-umum";

/** Keranjang tertahan in-memory (mock): baris daftar + payload JSON keranjang. */
interface HeldRecord extends HeldSaleRow {
  cashierId: string | null;
  data: string; // JSON: { lines, groupId, note }
}

/** Penjualan mock dengan tautan nota retur + pelanggan (kolom di SQLite). */
type MockSale = Sale & { refSaleId: string | null; customerId: string | null };

interface MockCustomer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
}
interface MockReceivable {
  id: string;
  customerId: string;
  saleId: string | null;
  amount: number;
  paidAmount: number;
  status: ReceivableStatus;
  createdAt: string;
  note: string | null;
}
interface MockReceivablePayment {
  id: string;
  receivableId: string;
  at: string;
  amount: number;
  method: PayMethod;
  userId: string | null;
  note: string | null;
}
interface MockPayable {
  id: string;
  supplierId: string | null;
  purchaseId: string | null;
  amount: number;
  paidAmount: number;
  status: PayableStatus;
  dueDate: string | null;
  createdAt: string;
  note: string | null;
}
interface MockPayablePayment {
  id: string;
  payableId: string;
  at: string;
  amount: number;
  method: PayMethod;
  userId: string | null;
  note: string | null;
}
interface MockExpense {
  id: string;
  at: string;
  category: string | null;
  amount: number;
  note: string | null;
  userId: string | null;
}
interface MockAuditLog {
  id: string;
  at: string;
  userId: string | null;
  userName: string | null;
  action: string;
  detail: string | null;
  refType: string | null;
  refId: string | null;
  approvedBy: string | null;
}
interface MockConsignment {
  id: string;
  number: string;
  supplierId: string | null;
  warehouseId: string;
  at: string;
  status: ConsignmentStatus;
  note: string | null;
  userId: string | null;
}
interface MockConsignmentItem {
  id: string;
  consignmentId: string;
  productId: string;
  variantId: string;
  name: string;
  qty: number;
  unitPrice: number;
  qtyReturned: number;
  qtySold: number;
}

/** Sesi kas mock (nama pembuka/penutup diselesaikan saat baca). */
interface MockCashSession {
  id: string;
  openedAt: string;
  openedBy: string | null;
  openingFloat: number;
  closedAt: string | null;
  closedBy: string | null;
  countedCash: number | null;
  expectedCash: number | null;
  status: "OPEN" | "CLOSED";
  note: string | null;
}
interface MockCashMovement {
  id: string;
  sessionId: string;
  at: string;
  type: "CASH_IN" | "CASH_OUT";
  amount: number;
  note: string | null;
  userId: string | null;
}

export interface Store {
  categories: Category[];
  products: Product[];
  variants: ProductVariant[];
  productUnits: MockUnit[];
  warehouses: Warehouse[];
  barcodes: Barcode[];
  movements: StockMovement[];
  sales: MockSale[];
  saleItems: SaleItem[];
  payments: Payment[];
  heldSales: HeldRecord[];
  cashSessions: MockCashSession[];
  cashMovements: MockCashMovement[];
  customers: MockCustomer[];
  receivables: MockReceivable[];
  receivablePayments: MockReceivablePayment[];
  payables: MockPayable[];
  payablePayments: MockPayablePayment[];
  expenses: MockExpense[];
  auditLogs: MockAuditLog[];
  promos: Promo[];
  consignments: MockConsignment[];
  consignmentItems: MockConsignmentItem[];
  suppliers: Supplier[];
  purchases: MockPurchase[];
  purchaseItems: MockPurchaseItem[];
  purchaseOrders: MockPurchaseOrder[];
  purchaseOrderItems: MockPurchaseOrderItem[];
  purchaseReturns: MockPurchaseReturn[];
  purchaseReturnItems: MockPurchaseReturnItem[];
  customerGroups: CustomerGroup[];
  variantPrices: MockVariantPrice[];
  stockBatches: MockBatch[];
  opnames: MockOpname[];
  opnameItems: MockOpnameItem[];
  transfers: MockTransfer[];
  transferItems: MockTransferItem[];
  store: StoreInfo;
  printer: PrinterConfig | null;
  receipt: ReceiptConfig;
  printPrefs: PrintPrefs;
  taxPrefs: TaxPrefs;
  shiftPrefs: ShiftPrefs;
  roles: MockRole[];
  users: MockUser[];
}

// Pengaturan (toko + printer) dipersisten ke localStorage agar bertahan saat
// refresh di browser dev. Data lain (produk/penjualan) tetap in-memory.
const SETTINGS_KEY = "pos.settings.v1";

function loadSettings(): {
  store: StoreInfo;
  printer: PrinterConfig | null;
  receipt: ReceiptConfig;
  printPrefs: PrintPrefs;
  taxPrefs: TaxPrefs;
  shiftPrefs: ShiftPrefs;
} {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        store: p.store ?? SEED_STORE,
        printer: p.printer ?? null,
        receipt: mergeReceiptConfig(p.receipt),
        printPrefs: mergePrintPrefs(p.printPrefs),
        taxPrefs: mergeTaxPrefs(p.taxPrefs),
        shiftPrefs: mergeShiftPrefs(p.shiftPrefs),
      };
    }
  } catch {
    /* localStorage tak tersedia → pakai default */
  }
  return {
    store: SEED_STORE,
    printer: null,
    receipt: mergeReceiptConfig(null),
    printPrefs: mergePrintPrefs(null),
    taxPrefs: mergeTaxPrefs(null),
    shiftPrefs: mergeShiftPrefs(null),
  };
}

// PRNG kecil (xorshift32) berbenih tetap → transaksi contoh identik tiap load,
// sehingga laporan stabil saat dev di browser.
function makeRng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0xffffffff;
  };
}

// Isi beberapa transaksi contoh selama 7 hari terakhir (termasuk hari ini),
// agar modul Laporan langsung ada datanya di mode mock.
function seedSampleSales(s: Store) {
  if (!s.products.length) return;
  const rng = makeRng(20261128);
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  for (let d = 6; d >= 0; d--) {
    const salesToday = 2 + Math.floor(rng() * 3); // 2–4 transaksi/hari
    for (let n = 1; n <= salesToday; n++) {
      const at = new Date();
      at.setDate(at.getDate() - d);
      at.setHours(9 + Math.floor(rng() * 10), Math.floor(rng() * 60), 0, 0);

      const itemCount = 1 + Math.floor(rng() * 3); // 1–3 jenis
      const lines: CartLine[] = [];
      for (let i = 0; i < itemCount; i++) {
        const p = pick(s.products);
        if (lines.some((l) => l.productId === p.id)) continue;
        const variantId = s.variants.find((v) => v.productId === p.id)?.id ?? "";
        lines.push({
          productId: p.id,
          variantId,
          name: p.name,
          price: p.sellPrice,
          qty: 1 + Math.floor(rng() * 2), // 1–2
          unitName: p.unit,
          unitFactor: 1,
          taxRate: p.taxRate,
        });
      }
      if (!lines.length) continue;

      const totals = calcTotals(lines);
      const method: PayMethod =
        rng() < 0.7 ? "CASH" : rng() < 0.5 ? "QRIS" : "CARD";
      const paid =
        method === "CASH" ? Math.ceil(totals.total / 1000) * 1000 : totals.total;
      const number = invoiceNumber(at, n);
      const saleId = uid();
      const iso = at.toISOString();

      s.sales.push({
        id: saleId,
        number,
        at: iso,
        cashierId: null,
        status: "COMPLETED",
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change: changeFor(totals.total, paid),
        note: null,
        refSaleId: null,
        customerId: null,
      });
      for (const l of lines) {
        const cost = s.products.find((pp) => pp.id === l.productId)?.costPrice ?? 0;
        const variantId = s.variants.find((v) => v.productId === l.productId)?.id ?? "";
        s.saleItems.push({
          id: uid(),
          saleId,
          productId: l.productId,
          variantId,
          name: l.name,
          qty: l.qty,
          price: l.price,
          cost,
          unitName: l.unitName,
          unitFactor: l.unitFactor,
          discount: 0,
          lineTotal: lineTotal(l),
        });
        s.movements.push({
          id: uid(),
          productId: l.productId,
          variantId,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "SALE",
          qty: -l.qty,
          ref: number,
          at: iso,
          userId: null,
        });
      }
      s.payments.push({ id: uid(), saleId, method, amount: paid, at: iso });
    }
  }
}

function seed(): Store {
  const settings = loadSettings();
  const s: Store = {
    categories: [],
    products: [],
    variants: [],
    productUnits: [],
    warehouses: [
      { id: DEFAULT_WAREHOUSE_ID, name: "Gudang Utama", isDefault: true, isActive: true },
    ],
    barcodes: [],
    movements: [],
    sales: [],
    saleItems: [],
    payments: [],
    heldSales: [],
    cashSessions: [],
    cashMovements: [],
    customers: [],
    receivables: [],
    receivablePayments: [],
    payables: [],
    payablePayments: [],
    expenses: [],
    auditLogs: [],
    promos: [],
    consignments: [],
    consignmentItems: [],
    suppliers: [],
    purchases: [],
    purchaseItems: [],
    purchaseOrders: [],
    purchaseOrderItems: [],
    purchaseReturns: [],
    purchaseReturnItems: [],
    customerGroups: [
      { id: DEFAULT_GROUP_ID, name: "Umum", isDefault: true, isActive: true },
    ],
    variantPrices: [],
    stockBatches: [],
    opnames: [],
    opnameItems: [],
    transfers: [],
    transferItems: [],
    store: settings.store,
    printer: settings.printer,
    receipt: settings.receipt,
    printPrefs: settings.printPrefs,
    taxPrefs: settings.taxPrefs,
    shiftPrefs: settings.shiftPrefs,
    roles: [],
    users: [],
  };

  // Peran bawaan + permission default
  const roleByName = new Map<string, MockRole>();
  for (const r of DEFAULT_ROLES) {
    const role: MockRole = {
      id: uid(),
      name: r.name,
      isSuperadmin: r.isSuperadmin,
      isSystem: r.isSystem,
      permissions: [...r.permissions],
    };
    s.roles.push(role);
    roleByName.set(r.name, role);
  }
  // Pengguna demo (dipetakan ke peran lewat roleName)
  for (const u of DEMO_USERS) {
    const role = roleByName.get(u.roleName) ?? s.roles[s.roles.length - 1];
    s.users.push({
      id: uid(),
      name: u.name,
      username: u.username,
      isActive: true,
      roleId: role.id,
      pin: u.pin,
    });
  }

  for (const [catName, items] of Object.entries(SEED_CATALOG)) {
    const category: Category = { id: uid(), name: catName };
    s.categories.push(category);
    for (const p of items) {
      const product: Product = {
        id: uid(),
        name: p.name,
        sku: p.sku,
        categoryId: category.id,
        unit: p.unit ?? "pcs",
        costPrice: p.cost,
        sellPrice: p.sell,
        taxRate: p.taxRate ?? 0,
        isActive: true,
      };
      s.products.push(product);
      s.productUnits.push({
        id: uid(),
        productId: product.id,
        name: product.unit,
        factor: 1,
        isBase: true,
        isActive: true,
      });
      const variant: ProductVariant = {
        id: uid(),
        productId: product.id,
        name: "Default",
        sku: p.sku,
        costPrice: p.cost,
        sellPrice: p.sell,
        taxRate: p.taxRate ?? 0,
        isActive: true,
        minStock: 5,
        isArchived: false,
      };
      s.variants.push(variant);
      s.barcodes.push({
        id: uid(),
        code: p.barcode,
        productId: product.id,
        variantId: variant.id,
      });
      if (p.stock > 0) {
        s.movements.push({
          id: uid(),
          productId: product.id,
          variantId: variant.id,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "OPNAME",
          qty: p.stock,
          ref: "SEED-STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
    }
  }
  seedSampleSales(s);
  return s;
}

export function createMockRepo(): Repo {
  const db = seed();

  const persistSettings = () => {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          store: db.store,
          printer: db.printer,
          receipt: db.receipt,
          printPrefs: db.printPrefs,
          taxPrefs: db.taxPrefs,
          shiftPrefs: db.shiftPrefs,
        }),
      );
    } catch {
      /* abaikan bila localStorage tak tersedia */
    }
  };

  // Stok varian; bila warehouseId diisi hanya hitung gudang itu, kalau tidak global.
  const variantStockOf = (variantId: string, warehouseId?: string) =>
    db.movements
      .filter(
        (m) => m.variantId === variantId && (warehouseId === undefined || m.warehouseId === warehouseId),
      )
      .reduce((sum, m) => sum + m.qty, 0);

  // Varian → baris terhitung (nama produk, kategori, barcode, stok di gudang terpilih).
  const variantRow = (v: ProductVariant, warehouseId?: string): VariantRow => {
    const p = db.products.find((x) => x.id === v.productId);
    const cat = p ? db.categories.find((c) => c.id === p.categoryId) : undefined;
    const bc = db.barcodes.find((b) => b.variantId === v.id);
    return {
      id: v.id,
      productId: v.productId,
      productName: p?.name ?? "–",
      variantName: v.name,
      sku: v.sku,
      barcode: bc?.code ?? null,
      unit: p?.unit ?? "pcs",
      categoryName: cat?.name ?? null,
      costPrice: v.costPrice,
      sellPrice: v.sellPrice,
      taxRate: v.taxRate,
      isActive: v.isActive,
      minStock: v.minStock,
      stock: variantStockOf(v.id, warehouseId),
      prices: db.variantPrices
        .filter((p) => p.variantId === v.id)
        .map((p) => ({ groupId: p.groupId, unitName: p.unitName, minQty: p.minQty, price: p.price })),
    };
  };

  const roleOf = (roleId: string) => db.roles.find((r) => r.id === roleId);
  const toPublicUser = (u: MockUser): User => {
    const role = roleOf(u.roleId);
    return {
      id: u.id,
      name: u.name,
      username: u.username,
      isActive: u.isActive,
      roleId: u.roleId,
      roleName: role?.name ?? "–",
      isSuperadmin: role?.isSuperadmin ?? false,
      permissions: role?.isSuperadmin ? [] : [...(role?.permissions ?? [])],
    };
  };

  return {
    // Slice per-domain (lihat data/mock/*). Modul yang belum dipecah masih inline.
    ...createMockSettingsRepo({ db, persistSettings }),
    ...createMockCatalogRepo({ db, variantRow }),
    ...createMockUnitsRepo({ db }),
    ...createMockInventoryRepo({ db, variantStockOf }),
    ...createMockSalesRepo({ db, variantStockOf }),
    ...createMockPurchasingRepo({ db, variantStockOf }),
    ...createMockCashRepo({ db }),

    // ---- Pelanggan (CRM) ----
    async listCustomers(query?: string): Promise<CustomerRow[]> {
      const q = query?.trim().toLowerCase() ?? "";
      return db.customers
        .filter((c) => c.isActive)
        .filter(
          (c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? "").toLowerCase().includes(q),
        )
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({
          ...c,
          outstanding: db.receivables
            .filter((r) => r.customerId === c.id && r.status === "OPEN")
            .reduce((s, r) => s + (r.amount - r.paidAmount), 0),
          totalSpent: db.sales
            .filter((s) => s.customerId === c.id && (s.status === "COMPLETED" || s.status === "RETURNED"))
            .reduce((sum, s) => sum + s.total, 0),
        }));
    },

    async createCustomer(input: NewCustomerInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama pelanggan wajib diisi");
      const id = uid();
      db.customers.push({
        id,
        name,
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        note: input.note?.trim() || null,
        isActive: true,
      });
      return id;
    },

    async updateCustomer(input: UpdateCustomerInput): Promise<void> {
      const c = db.customers.find((x) => x.id === input.id);
      if (!c) throw new Error("Pelanggan tidak ditemukan");
      if (input.name !== undefined) c.name = input.name.trim();
      if (input.phone !== undefined) c.phone = input.phone?.trim() || null;
      if (input.address !== undefined) c.address = input.address?.trim() || null;
      if (input.note !== undefined) c.note = input.note?.trim() || null;
      if (input.isActive !== undefined) c.isActive = input.isActive;
    },

    async getCustomer(id: string): Promise<Customer | null> {
      const c = db.customers.find((x) => x.id === id);
      return c ? { ...c } : null;
    },

    // ---- Piutang (kasbon) ----
    async listReceivables(opts): Promise<ReceivableRow[]> {
      const custName = (id: string) => db.customers.find((c) => c.id === id)?.name ?? null;
      return db.receivables
        .filter(
          (r) =>
            (!opts?.customerId || r.customerId === opts.customerId) &&
            (!opts?.status || r.status === opts.status),
        )
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((r) => ({
          id: r.id,
          customerId: r.customerId,
          customerName: custName(r.customerId),
          saleId: r.saleId,
          saleNumber: r.saleId ? db.sales.find((s) => s.id === r.saleId)?.number ?? null : null,
          amount: r.amount,
          paidAmount: r.paidAmount,
          remaining: r.amount - r.paidAmount,
          status: r.status,
          createdAt: r.createdAt,
          note: r.note,
        }));
    },

    async listReceivablePayments(receivableId: string): Promise<ReceivablePaymentRow[]> {
      const nameOf = (id: string | null) => db.users.find((u) => u.id === id)?.name ?? null;
      return db.receivablePayments
        .filter((p) => p.receivableId === receivableId)
        .slice()
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .map((p) => ({
          id: p.id,
          at: p.at,
          amount: p.amount,
          method: p.method,
          userName: nameOf(p.userId),
          note: p.note,
        }));
    },

    async payReceivable(input: PayReceivableInput): Promise<void> {
      const r = db.receivables.find((x) => x.id === input.receivableId);
      if (!r) throw new Error("Piutang tidak ditemukan");
      if (r.status === "PAID") throw new Error("Piutang sudah lunas");
      const amt = Math.round(input.amount || 0);
      const remaining = r.amount - r.paidAmount;
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      if (amt > remaining) throw new Error(`Nominal melebihi sisa piutang (${remaining})`);
      const iso = new Date().toISOString();
      db.receivablePayments.push({
        id: uid(),
        receivableId: r.id,
        at: iso,
        amount: amt,
        method: input.method,
        userId: input.userId ?? null,
        note: input.note ?? null,
      });
      r.paidAmount += amt;
      if (r.paidAmount >= r.amount) r.status = "PAID";
      if (input.method === "CASH") {
        const active = db.cashSessions.find((x) => x.status === "OPEN");
        if (active)
          db.cashMovements.push({
            id: uid(),
            sessionId: active.id,
            at: iso,
            type: "CASH_IN",
            amount: amt,
            note: "Pelunasan piutang",
            userId: input.userId ?? null,
          });
      }
    },

    // ---- Hutang supplier (accounts payable) ----
    async listPayables(opts): Promise<PayableRow[]> {
      const supName = (id: string | null) =>
        id ? db.suppliers.find((s) => s.id === id)?.name ?? null : null;
      const purNumber = (id: string | null) =>
        id ? db.purchases.find((p) => p.id === id)?.number ?? null : null;
      return db.payables
        .filter(
          (pb) =>
            (!opts?.supplierId || pb.supplierId === opts.supplierId) &&
            (!opts?.status || pb.status === opts.status),
        )
        .slice()
        .sort((a, b) => {
          // Jatuh tempo terdekat dulu (OPEN di atas), null di akhir.
          if (a.status !== b.status) return a.status === "PAID" ? 1 : -1;
          if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
          if (a.dueDate) return -1;
          if (b.dueDate) return 1;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        })
        .map((pb) => ({
          id: pb.id,
          supplierId: pb.supplierId,
          supplierName: supName(pb.supplierId),
          purchaseId: pb.purchaseId,
          purchaseNumber: purNumber(pb.purchaseId),
          amount: pb.amount,
          paidAmount: pb.paidAmount,
          remaining: pb.amount - pb.paidAmount,
          status: pb.status,
          dueDate: pb.dueDate,
          createdAt: pb.createdAt,
          note: pb.note,
        }));
    },

    async listPayablePayments(payableId: string): Promise<PayablePaymentRow[]> {
      const nameOf = (id: string | null) => db.users.find((u) => u.id === id)?.name ?? null;
      return db.payablePayments
        .filter((p) => p.payableId === payableId)
        .slice()
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .map((p) => ({
          id: p.id,
          at: p.at,
          amount: p.amount,
          method: p.method,
          userName: nameOf(p.userId),
          note: p.note,
        }));
    },

    async paySupplier(input: PaySupplierInput): Promise<void> {
      const pb = db.payables.find((x) => x.id === input.payableId);
      if (!pb) throw new Error("Hutang tidak ditemukan");
      if (pb.status === "PAID") throw new Error("Hutang sudah lunas");
      const amt = Math.round(input.amount || 0);
      const remaining = pb.amount - pb.paidAmount;
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      if (amt > remaining) throw new Error(`Nominal melebihi sisa hutang (${remaining})`);
      db.payablePayments.push({
        id: uid(),
        payableId: pb.id,
        at: new Date().toISOString(),
        amount: amt,
        method: input.method,
        userId: input.userId ?? null,
        note: input.note ?? null,
      });
      pb.paidAmount += amt;
      if (pb.paidAmount >= pb.amount) pb.status = "PAID";
    },

    // ---- Jejak audit & persetujuan manajer ----
    async logAudit(entry: AuditEntryInput): Promise<void> {
      db.auditLogs.push({
        id: uid(),
        at: new Date().toISOString(),
        userId: entry.userId ?? null,
        userName: entry.userName ?? null,
        action: entry.action,
        detail: entry.detail ?? null,
        refType: entry.refType ?? null,
        refId: entry.refId ?? null,
        approvedBy: entry.approvedBy ?? null,
      });
    },

    async listAuditLogs(opts): Promise<AuditLogRow[]> {
      const from = opts?.fromISO ? new Date(opts.fromISO).getTime() : -Infinity;
      const to = opts?.toISO ? new Date(opts.toISO).getTime() : Infinity;
      return db.auditLogs
        .filter((a) => {
          const t = new Date(a.at).getTime();
          return (!opts?.action || a.action === opts.action) && t >= from && t <= to;
        })
        .slice()
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, Math.max(1, Math.round(opts?.limit ?? 200)))
        .map((a) => ({ ...a }));
    },

    async verifyManagerPin(pin: string): Promise<{ id: string; name: string } | null> {
      for (const u of db.users) {
        if (!u.isActive || u.pin !== pin) continue;
        const role = db.roles.find((r) => r.id === u.roleId);
        const isManager = !!role?.isSuperadmin || (role?.permissions ?? []).includes("pengaturan.manage");
        if (isManager) return { id: u.id, name: u.name };
      }
      return null;
    },

    // ---- Konsinyasi / titip jual ----
    async listConsignments(opts): Promise<ConsignmentRow[]> {
      const supName = (id: string | null) =>
        id ? db.suppliers.find((s) => s.id === id)?.name ?? null : null;
      return db.consignments
        .filter((c) => !opts?.status || c.status === opts.status)
        .slice()
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .map((c) => {
          const its = db.consignmentItems.filter((i) => i.consignmentId === c.id);
          return {
            id: c.id,
            number: c.number,
            at: c.at,
            supplierName: supName(c.supplierId),
            status: c.status,
            itemCount: its.length,
            totalQty: its.reduce((s, i) => s + i.qty, 0),
            estValue: its.reduce((s, i) => s + i.qty * i.unitPrice, 0),
          };
        });
    },

    async getConsignment(id: string): Promise<ConsignmentDetail | null> {
      const c = db.consignments.find((x) => x.id === id);
      if (!c) return null;
      const items: ConsignmentItemRow[] = db.consignmentItems
        .filter((i) => i.consignmentId === id)
        .map((i) => ({
          id: i.id,
          variantId: i.variantId,
          name: i.name,
          qty: i.qty,
          unitPrice: i.unitPrice,
          qtyReturned: i.qtyReturned,
          qtySold: i.qtySold,
        }));
      return {
        id: c.id,
        number: c.number,
        at: c.at,
        supplierId: c.supplierId,
        supplierName: c.supplierId ? db.suppliers.find((s) => s.id === c.supplierId)?.name ?? null : null,
        status: c.status,
        note: c.note,
        items,
      };
    },

    async createConsignment(input: CreateConsignmentInput): Promise<{ id: string; number: string }> {
      if (!input.supplierId) throw new Error("Pilih consignor (pemilik barang)");
      const lines = input.items;
      if (!lines.length) throw new Error("Belum ada barang dititipkan");
      for (const l of lines) {
        if (!Number.isFinite(l.qty) || l.qty <= 0) throw new Error("Jumlah titip harus lebih dari 0");
        if (!Number.isFinite(l.unitPrice) || l.unitPrice < 0) throw new Error("Harga titip tidak valid");
        if (!db.variants.some((v) => v.id === l.variantId)) throw new Error("Varian tidak ditemukan");
      }
      const now = new Date();
      const iso = now.toISOString();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const seq = db.consignments.filter((c) => new Date(c.at).getTime() >= startOfDay).length + 1;
      const number = consignmentNumber(now, seq);
      const consignmentId = uid();
      const userId = input.userId ?? null;
      const warehouseId = input.warehouseId ?? DEFAULT_WAREHOUSE_ID;

      for (const l of lines) {
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        const curStock = variantStockOf(l.variantId);
        const newStock = curStock + l.qty;
        variant.costPrice =
          newStock > 0 ? Math.round((curStock * variant.costPrice + l.qty * l.unitPrice) / newStock) : variant.costPrice;
        const name =
          variant.name && variant.name !== "Default" ? `${product?.name ?? ""} – ${variant.name}` : product?.name ?? "";
        db.movements.push({
          id: uid(),
          productId: variant.productId,
          variantId: l.variantId,
          warehouseId,
          type: "PURCHASE",
          qty: l.qty,
          ref: number,
          at: iso,
          userId,
        });
        db.consignmentItems.push({
          id: uid(),
          consignmentId,
          productId: variant.productId,
          variantId: l.variantId,
          name,
          qty: l.qty,
          unitPrice: l.unitPrice,
          qtyReturned: 0,
          qtySold: 0,
        });
      }
      db.consignments.push({
        id: consignmentId,
        number,
        supplierId: input.supplierId,
        warehouseId,
        at: iso,
        status: "OPEN",
        note: input.note ?? null,
        userId,
      });
      return { id: consignmentId, number };
    },

    async settleConsignment(input: SettleConsignmentInput): Promise<void> {
      const c = db.consignments.find((x) => x.id === input.id);
      if (!c) throw new Error("Konsinyasi tidak ditemukan");
      if (c.status !== "OPEN") throw new Error("Konsinyasi sudah diselesaikan");
      const items = db.consignmentItems.filter((i) => i.consignmentId === input.id);
      const retMap = new Map(input.returns.map((r) => [r.itemId, Math.max(0, Math.round(r.returnedQty))]));
      const iso = new Date().toISOString();
      const userId = input.userId ?? null;
      let soldAmount = 0;
      for (const it of items) {
        const returnedQty = Math.min(retMap.get(it.id) ?? 0, it.qty);
        const soldQty = it.qty - returnedQty;
        it.qtyReturned = returnedQty;
        it.qtySold = soldQty;
        soldAmount += soldQty * it.unitPrice;
        if (returnedQty > 0) {
          db.movements.push({
            id: uid(),
            productId: it.productId,
            variantId: it.variantId,
            warehouseId: c.warehouseId,
            type: "RETURN",
            qty: -returnedQty,
            ref: c.number,
            at: iso,
            userId,
          });
        }
      }
      if (soldAmount > 0 && !c.supplierId)
        throw new Error("Konsinyasi tanpa consignor tidak bisa menagih penjualan");
      if (soldAmount > 0 && c.supplierId) {
        db.payables.push({
          id: uid(),
          supplierId: c.supplierId,
          purchaseId: null,
          amount: soldAmount,
          paidAmount: 0,
          status: "OPEN",
          dueDate: input.dueDate ?? null,
          createdAt: iso,
          note: `Konsinyasi ${c.number}`,
        });
      }
      c.status = "SETTLED";
    },

    // ---- Promo (diskon otomatis & voucher) ----
    async listPromos(opts): Promise<Promo[]> {
      return db.promos
        .filter((p) => !opts?.activeOnly || p.isActive)
        .slice()
        .sort(
          (a, b) =>
            b.priority - a.priority ||
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )
        .map((p) => ({ ...p, daysOfWeek: [...p.daysOfWeek] }));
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
      db.promos.push({
        id,
        name,
        kind: input.kind,
        value: Math.round(input.value || 0),
        minSpend: Math.max(0, Math.round(input.minSpend ?? 0)),
        maxDiscount: Math.max(0, Math.round(input.maxDiscount ?? 0)),
        code: input.code?.trim() || null,
        startDate: input.startDate || null,
        endDate: input.endDate || null,
        daysOfWeek: [...(input.daysOfWeek ?? [])],
        startTime: input.startTime || null,
        endTime: input.endTime || null,
        priority: Math.round(input.priority ?? 0),
        isActive: input.isActive !== false,
        createdAt: new Date().toISOString(),
        buyVariantId: input.buyVariantId || null,
        buyQty: Math.max(0, Math.round(input.buyQty ?? 0)),
        getVariantId: input.getVariantId || null,
        getQty: Math.max(0, Math.round(input.getQty ?? 0)),
        getDiscountPct: Math.max(0, Math.min(100, Math.round(input.getDiscountPct ?? 0))),
      });
      return id;
    },

    async updatePromo(input: UpdatePromoInput): Promise<void> {
      const p = db.promos.find((x) => x.id === input.id);
      if (!p) throw new Error("Promo tidak ditemukan");
      if (input.name !== undefined) p.name = input.name.trim();
      if (input.kind !== undefined) p.kind = input.kind;
      if (input.value !== undefined) p.value = Math.round(input.value);
      if (input.minSpend !== undefined) p.minSpend = Math.max(0, Math.round(input.minSpend));
      if (input.maxDiscount !== undefined) p.maxDiscount = Math.max(0, Math.round(input.maxDiscount));
      if (input.code !== undefined) p.code = input.code?.trim() || null;
      if (input.startDate !== undefined) p.startDate = input.startDate || null;
      if (input.endDate !== undefined) p.endDate = input.endDate || null;
      if (input.daysOfWeek !== undefined) p.daysOfWeek = [...input.daysOfWeek];
      if (input.startTime !== undefined) p.startTime = input.startTime || null;
      if (input.endTime !== undefined) p.endTime = input.endTime || null;
      if (input.priority !== undefined) p.priority = Math.round(input.priority);
      if (input.isActive !== undefined) p.isActive = input.isActive;
      if (input.buyVariantId !== undefined) p.buyVariantId = input.buyVariantId || null;
      if (input.buyQty !== undefined) p.buyQty = Math.max(0, Math.round(input.buyQty));
      if (input.getVariantId !== undefined) p.getVariantId = input.getVariantId || null;
      if (input.getQty !== undefined) p.getQty = Math.max(0, Math.round(input.getQty));
      if (input.getDiscountPct !== undefined)
        p.getDiscountPct = Math.max(0, Math.min(100, Math.round(input.getDiscountPct)));
    },

    async deletePromo(id: string): Promise<void> {
      db.promos = db.promos.filter((p) => p.id !== id);
    },

    // ---- Stok mati (slow-moving) ----
    async listDeadStock(opts): Promise<DeadStockRow[]> {
      const days = Math.max(1, Math.round(opts?.days ?? 60));
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const now = Date.now();
      // Penjualan terakhir per varian (status COMPLETED/RETURNED).
      const lastSold = new Map<string, string>();
      for (const si of db.saleItems) {
        const s = db.sales.find((x) => x.id === si.saleId);
        if (!s || (s.status !== "COMPLETED" && s.status !== "RETURNED")) continue;
        const prev = lastSold.get(si.variantId);
        if (!prev || s.at > prev) lastSold.set(si.variantId, s.at);
      }
      const out: DeadStockRow[] = [];
      for (const v of db.variants) {
        if (!v.isActive) continue;
        const p = db.products.find((x) => x.id === v.productId);
        if (!p || !p.isActive) continue;
        const stock = variantStockOf(v.id);
        if (stock <= 0) continue;
        const lastSoldAt = lastSold.get(v.id) ?? null;
        if (lastSoldAt != null && lastSoldAt >= cutoff) continue;
        out.push({
          variantId: v.id,
          productName: p.name,
          variantName: v.name && v.name !== "Default" ? v.name : null,
          sku: v.sku,
          categoryName: db.categories.find((c) => c.id === p.categoryId)?.name ?? null,
          unit: p.unit,
          stock,
          costPrice: v.costPrice,
          stockValue: stock * v.costPrice,
          lastSoldAt,
          daysSinceSold: lastSoldAt
            ? Math.floor((now - new Date(lastSoldAt).getTime()) / 86_400_000)
            : null,
        });
      }
      return out.sort(
        (a, b) =>
          (b.daysSinceSold ?? Infinity) - (a.daysSinceSold ?? Infinity) ||
          b.stockValue - a.stockValue,
      );
    },

    // ---- Pengeluaran operasional ----
    async listExpenses(opts): Promise<ExpenseRow[]> {
      const from = opts?.fromISO ? new Date(opts.fromISO).getTime() : -Infinity;
      const to = opts?.toISO ? new Date(opts.toISO).getTime() : Infinity;
      const nameOf = (id: string | null) => db.users.find((u) => u.id === id)?.name ?? null;
      return db.expenses
        .filter((e) => {
          const t = new Date(e.at).getTime();
          return t >= from && t <= to;
        })
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, opts?.limit ?? 200)
        .map((e) => ({
          id: e.id,
          at: e.at,
          category: e.category,
          amount: e.amount,
          note: e.note,
          userName: nameOf(e.userId),
        }));
    },

    async createExpense(input: NewExpenseInput): Promise<string> {
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal pengeluaran harus lebih dari nol");
      const id = uid();
      db.expenses.push({
        id,
        at: input.at ?? new Date().toISOString(),
        category: input.category?.trim() || null,
        amount: amt,
        note: input.note?.trim() || null,
        userId: input.userId ?? null,
      });
      return id;
    },

    async deleteExpense(id: string): Promise<void> {
      db.expenses = db.expenses.filter((e) => e.id !== id);
    },

    async expensesTotal(fromISO: string, toISO: string): Promise<number> {
      const from = new Date(fromISO).getTime();
      const to = new Date(toISO).getTime();
      return db.expenses
        .filter((e) => {
          const t = new Date(e.at).getTime();
          return t >= from && t <= to;
        })
        .reduce((s, e) => s + e.amount, 0);
    },

    async getSalesReport(fromISO: string, toISO: string): Promise<SalesReport> {
      const from = new Date(fromISO).getTime();
      const to = new Date(toISO).getTime();
      const inRange = db.sales.filter((sl) => {
        if (sl.status !== "COMPLETED" && sl.status !== "RETURNED") return false;
        const t = new Date(sl.at).getTime();
        return t >= from && t <= to;
      });
      const ids = new Set(inRange.map((sl) => sl.id));
      const items = db.saleItems.filter((i) => ids.has(i.saleId));
      const pays = db.payments.filter((p) => ids.has(p.saleId));
      // HPP sudah di-snapshot di SaleItem.cost.
      return buildSalesReport(fromISO, toISO, inRange, items, pays);
    },

    async listUsers(): Promise<User[]> {
      return db.users.map(toPublicUser);
    },

    async login(username: string, pin: string): Promise<User | null> {
      const u = db.users.find(
        (x) =>
          x.isActive &&
          x.username.toLowerCase() === username.trim().toLowerCase() &&
          x.pin === pin,
      );
      return u ? toPublicUser(u) : null;
    },

    async listPermissions(): Promise<Permission[]> {
      return PERMISSIONS;
    },

    async listRoles(): Promise<RoleWithPermissions[]> {
      return db.roles.map((r) => ({
        id: r.id,
        name: r.name,
        isSuperadmin: r.isSuperadmin,
        isSystem: r.isSystem,
        permissions: [...r.permissions],
      }));
    },

    async createRole(input: SaveRoleInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      if (db.roles.some((r) => r.name.toLowerCase() === name.toLowerCase()))
        throw new Error(`Peran "${name}" sudah ada`);
      const role: MockRole = {
        id: uid(),
        name,
        isSuperadmin: false,
        isSystem: false,
        permissions: [...input.permissions],
      };
      db.roles.push(role);
      return role.id;
    },

    async updateRole(id: string, input: SaveRoleInput): Promise<void> {
      const role = db.roles.find((r) => r.id === id);
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSuperadmin)
        throw new Error("Peran Superadmin tidak dapat diubah");
      const name = input.name.trim();
      if (!name) throw new Error("Nama peran wajib diisi");
      if (
        db.roles.some(
          (r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase(),
        )
      )
        throw new Error(`Peran "${name}" sudah ada`);
      if (!role.isSystem) role.name = name; // peran bawaan tak boleh ganti nama
      role.permissions = [...input.permissions];
    },

    async deleteRole(id: string): Promise<void> {
      const role = db.roles.find((r) => r.id === id);
      if (!role) throw new Error("Peran tidak ditemukan");
      if (role.isSystem) throw new Error("Peran bawaan tidak dapat dihapus");
      if (db.users.some((u) => u.roleId === id))
        throw new Error("Masih ada pengguna dengan peran ini");
      db.roles = db.roles.filter((r) => r.id !== id);
    },

    async createUser(input: NewUserInput): Promise<string> {
      const name = input.name.trim();
      const username = input.username.trim().toLowerCase();
      if (!name || !username) throw new Error("Nama & username wajib diisi");
      if (!input.pin.trim()) throw new Error("PIN wajib diisi");
      if (db.users.some((u) => u.username.toLowerCase() === username))
        throw new Error(`Username "${username}" sudah dipakai`);
      if (!db.roles.some((r) => r.id === input.roleId))
        throw new Error("Peran tidak valid");
      const u: MockUser = {
        id: uid(),
        name,
        username,
        isActive: true,
        roleId: input.roleId,
        pin: input.pin.trim(),
      };
      db.users.push(u);
      return u.id;
    },

    async updateUser(input: UpdateUserInput): Promise<void> {
      const u = db.users.find((x) => x.id === input.id);
      if (!u) throw new Error("Pengguna tidak ditemukan");
      if (input.name !== undefined) u.name = input.name.trim() || u.name;
      if (input.roleId !== undefined) {
        if (!db.roles.some((r) => r.id === input.roleId))
          throw new Error("Peran tidak valid");
        u.roleId = input.roleId;
      }
      if (input.isActive !== undefined) u.isActive = input.isActive;
      if (input.pin !== undefined && input.pin.trim()) u.pin = input.pin.trim();
    },
  };
}
