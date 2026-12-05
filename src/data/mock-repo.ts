// Repo in-memory untuk dev di browser (sebelum shell Tauri + SQLite ada).
// Perilakunya menyamai server actions versi lama: total dihitung ulang di sini,
// stok dilacak lewat ledger StockMovement, nama/harga di-snapshot di SaleItem.
// Data TIDAK persisten (hilang saat refresh) — hanya untuk mencoba UI.

import { calcTotals, changeFor, lineTotal, type CartLine } from "@/domain/cart";
import {
  invoiceNumber,
  opnameNumber,
  purchaseNumber,
  purchaseOrderNumber,
  purchaseReturnNumber,
  transferNumber,
} from "@/domain/format";
import { buildSalesReport } from "@/domain/report";
import { DEFAULT_ROLES, PERMISSIONS } from "@/domain/rbac";
import { DEMO_USERS, SEED_CATALOG, SEED_STORE } from "@/domain/seed-data";
import type {
  AdjustmentRow,
  Barcode,
  CashMovementRow,
  CashSession,
  CashSessionSummary,
  Category,
  Customer,
  CustomerGroup,
  CustomerRow,
  ExpenseRow,
  HeldSaleRow,
  PayMethod,
  Payment,
  ReceivablePaymentRow,
  ReceivableRow,
  ReceivableStatus,
  StockBatchRow,
  Permission,
  PrinterConfig,
  PrintPrefs,
  Product,
  ProductVariant,
  ProductWithVariants,
  Role,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseOrderStatus,
  PurchaseRow,
  ReceiptConfig,
  Sale,
  SaleDetail,
  SaleDetailItem,
  SaleItem,
  SaleListRow,
  SalesReport,
  StockLedgerRow,
  StockMovement,
  StockOpnameRow,
  StockTransferRow,
  StoreInfo,
  Supplier,
  User,
  VariantRow,
  Warehouse,
} from "@/domain/types";
import { mergePrintPrefs, mergeReceiptConfig } from "@/domain/types";
import type {
  AddCashMovementInput,
  CloseCashSessionInput,
  CreateProductFullInput,
  CreatePurchaseInput,
  CreateSaleInput,
  CreateSaleReturnInput,
  CreateTransferInput,
  HeldSaleData,
  HoldSaleInput,
  NewBatchInput,
  NewCustomerInput,
  NewExpenseInput,
  NewProductInput,
  OpenCashSessionInput,
  PayReceivableInput,
  UpdateCustomerInput,
  NewUserInput,
  NewVariantInput,
  Repo,
  RoleWithPermissions,
  SaleWithItems,
  SaveRoleInput,
  UpdateProductInput,
  UpdateUserInput,
  UpdateVariantInput,
} from "./repo";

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

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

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
interface MockExpense {
  id: string;
  at: string;
  category: string | null;
  amount: number;
  note: string | null;
  userId: string | null;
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

interface Store {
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
  expenses: MockExpense[];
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
  roles: MockRole[];
  users: MockUser[];
}

const DEFAULT_WAREHOUSE_ID = "wh-default";

// Pengaturan (toko + printer) dipersisten ke localStorage agar bertahan saat
// refresh di browser dev. Data lain (produk/penjualan) tetap in-memory.
const SETTINGS_KEY = "pos.settings.v1";

function loadSettings(): {
  store: StoreInfo;
  printer: PrinterConfig | null;
  receipt: ReceiptConfig;
  printPrefs: PrintPrefs;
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

// Rekap satu sesi kas dari data in-memory (mirror buildCashSummary SQLite).
function mockCashSummary(db: Store, session: MockCashSession): CashSessionSummary {
  const nameOf = (id: string | null) => db.users.find((u) => u.id === id)?.name ?? null;
  const open = new Date(session.openedAt).getTime();
  const close = session.closedAt ? new Date(session.closedAt).getTime() : Date.now();

  const methodMap = new Map<PayMethod, { amount: number; count: number }>();
  for (const p of db.payments) {
    const sale = db.sales.find((s) => s.id === p.saleId);
    if (!sale || (sale.status !== "COMPLETED" && sale.status !== "RETURNED")) continue;
    const t = new Date(p.at).getTime();
    if (t < open || t > close) continue;
    const m = methodMap.get(p.method) ?? { amount: 0, count: 0 };
    m.amount += p.amount;
    m.count += 1;
    methodMap.set(p.method, m);
  }
  const byMethod = [...methodMap.entries()].map(([method, v]) => ({
    method,
    amount: v.amount,
    count: v.count,
  }));
  const cashSales = methodMap.get("CASH")?.amount ?? 0;

  const sessMoves = db.cashMovements.filter((m) => m.sessionId === session.id);
  const cashIn = sessMoves.filter((m) => m.type === "CASH_IN").reduce((s, m) => s + m.amount, 0);
  const cashOut = sessMoves.filter((m) => m.type === "CASH_OUT").reduce((s, m) => s + m.amount, 0);
  const movements: CashMovementRow[] = sessMoves
    .slice()
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .map((m) => ({
      id: m.id,
      at: m.at,
      type: m.type,
      amount: m.amount,
      note: m.note,
      userName: nameOf(m.userId),
    }));

  const salesCount = db.sales.filter((s) => {
    if (s.status !== "COMPLETED") return false;
    const t = new Date(s.at).getTime();
    return t >= open && t <= close;
  }).length;

  const liveExpected = session.openingFloat + cashSales + cashIn - cashOut;
  const expectedCash = session.expectedCash ?? liveExpected;
  const variance = session.countedCash == null ? null : session.countedCash - expectedCash;

  const sessionOut: CashSession = {
    id: session.id,
    openedAt: session.openedAt,
    openedByName: nameOf(session.openedBy),
    openingFloat: session.openingFloat,
    closedAt: session.closedAt,
    closedByName: nameOf(session.closedBy),
    countedCash: session.countedCash,
    expectedCash: session.expectedCash,
    status: session.status,
    note: session.note,
  };
  return { session: sessionOut, cashSales, cashIn, cashOut, expectedCash, variance, salesCount, byMethod, movements };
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
    expenses: [],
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
        }),
      );
    } catch {
      /* abaikan bila localStorage tak tersedia */
    }
  };

  const variantStockOf = (variantId: string) =>
    db.movements
      .filter((m) => m.variantId === variantId)
      .reduce((sum, m) => sum + m.qty, 0);

  // Varian → baris terhitung (nama produk, kategori, barcode, stok).
  const variantRow = (v: ProductVariant): VariantRow => {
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
      stock: variantStockOf(v.id),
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
    async createProduct(input: NewProductInput) {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");

      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku && db.products.some((p) => p.sku === sku))
        throw new Error(`SKU "${sku}" sudah dipakai produk lain`);
      if (barcode && db.barcodes.some((b) => b.code === barcode))
        throw new Error(`Barcode "${barcode}" sudah dipakai produk lain`);

      let categoryId: string | null = null;
      const catName = input.categoryName?.trim();
      if (catName) {
        let cat = db.categories.find((c) => c.name === catName);
        if (!cat) {
          cat = { id: uid(), name: catName };
          db.categories.push(cat);
        }
        categoryId = cat.id;
      }

      const product: Product = {
        id: uid(),
        name,
        sku,
        categoryId,
        unit: input.unit?.trim() || "pcs",
        costPrice: Math.round(input.costPrice),
        sellPrice: Math.round(input.sellPrice),
        taxRate: 0,
        isActive: true,
      };
      db.products.push(product);
      // Satuan dasar produk (konversi; stok dalam satuan ini).
      db.productUnits.push({
        id: uid(),
        productId: product.id,
        name: product.unit,
        factor: 1,
        isBase: true,
        isActive: true,
      });

      // Varian default per produk (fondasi P1) — dibuat sebelum barcode.
      const variant: ProductVariant = {
        id: uid(),
        productId: product.id,
        name: "Default",
        sku,
        costPrice: product.costPrice,
        sellPrice: product.sellPrice,
        taxRate: 0,
        isActive: true,
        minStock: Math.max(0, Math.round(input.minStock ?? 5)),
        isArchived: false,
      };
      db.variants.push(variant);

      if (barcode)
        db.barcodes.push({
          id: uid(),
          code: barcode,
          productId: product.id,
          variantId: variant.id,
        });

      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        db.movements.push({
          id: uid(),
          productId: product.id,
          variantId: variant.id,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "OPNAME",
          qty: opening,
          ref: "STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
      return product.id;
    },

    async createProductWithVariants(input: CreateProductFullInput): Promise<string> {
      const name = input.name.trim();
      if (!name) throw new Error("Nama produk wajib diisi");
      const specs = input.variants ?? [];
      if (specs.length === 0) throw new Error("Produk harus punya minimal 1 varian");

      const seenName = new Set<string>();
      const seenSku = new Set<string>();
      const seenBc = new Set<string>();
      for (const s of specs) {
        const vn = (s.name ?? "").trim() || "Default";
        if (s.costPrice < 0 || s.sellPrice < 0) throw new Error("Harga tidak boleh negatif");
        const nk = vn.toLowerCase();
        if (seenName.has(nk)) throw new Error(`Nama varian "${vn}" duplikat`);
        seenName.add(nk);
        const sku = s.sku?.trim();
        if (sku) {
          if (seenSku.has(sku.toLowerCase())) throw new Error(`SKU "${sku}" duplikat di daftar`);
          seenSku.add(sku.toLowerCase());
          if (db.variants.some((v) => v.sku === sku))
            throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        }
        const bc = s.barcode?.trim();
        if (bc) {
          if (seenBc.has(bc.toLowerCase())) throw new Error(`Barcode "${bc}" duplikat di daftar`);
          seenBc.add(bc.toLowerCase());
          if (db.barcodes.some((b) => b.code === bc)) throw new Error(`Barcode "${bc}" sudah dipakai`);
        }
      }

      let categoryId: string | null = null;
      const catName = input.categoryName?.trim();
      if (catName) {
        let cat = db.categories.find((c) => c.name === catName);
        if (!cat) {
          cat = { id: uid(), name: catName };
          db.categories.push(cat);
        }
        categoryId = cat.id;
      }

      const baseUnit = input.unit?.trim() || "pcs";
      const first = specs[0];
      const product: Product = {
        id: uid(),
        name,
        sku: null,
        categoryId,
        unit: baseUnit,
        costPrice: Math.round(first.costPrice),
        sellPrice: Math.round(first.sellPrice),
        taxRate: 0,
        isActive: true,
      };
      db.products.push(product);
      db.productUnits.push({
        id: uid(),
        productId: product.id,
        name: baseUnit,
        factor: 1,
        isBase: true,
        isActive: true,
      });

      for (const s of specs) {
        const variant: ProductVariant = {
          id: uid(),
          productId: product.id,
          name: (s.name ?? "").trim() || "Default",
          sku: s.sku?.trim() || null,
          costPrice: Math.round(s.costPrice),
          sellPrice: Math.round(s.sellPrice),
          taxRate: 0,
          isActive: true,
          minStock: Math.max(0, Math.round(s.minStock ?? 5)),
          isArchived: false,
        };
        db.variants.push(variant);
        const bc = s.barcode?.trim();
        if (bc)
          db.barcodes.push({ id: uid(), code: bc, productId: product.id, variantId: variant.id });
        const opening = Math.round(s.openingStock ?? 0);
        if (opening > 0)
          db.movements.push({
            id: uid(),
            productId: product.id,
            variantId: variant.id,
            warehouseId: DEFAULT_WAREHOUSE_ID,
            type: "OPNAME",
            qty: opening,
            ref: "STOK-AWAL",
            at: new Date().toISOString(),
            userId: null,
          });
      }
      return product.id;
    },

    async updateProduct(input: UpdateProductInput): Promise<void> {
      const p = db.products.find((x) => x.id === input.id);
      if (!p) throw new Error("Produk tidak ditemukan");
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw new Error("Nama produk wajib diisi");
        p.name = name;
      }
      if (input.categoryId !== undefined) p.categoryId = input.categoryId;
      if (input.isActive !== undefined) p.isActive = input.isActive;
      if (input.unit !== undefined) {
        const unit = input.unit.trim() || "pcs";
        p.unit = unit;
        const base = db.productUnits.find((u) => u.productId === p.id && u.isBase);
        if (base) base.name = unit;
      }
    },

    async listCategories(): Promise<Category[]> {
      return [...db.categories]
        .map((c) => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createCategory(name: string): Promise<string> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      const ex = db.categories.find((c) => c.name.toLowerCase() === n.toLowerCase());
      if (ex) return ex.id;
      const cat: Category = { id: uid(), name: n };
      db.categories.push(cat);
      return cat.id;
    },

    async updateCategory(id: string, name: string): Promise<void> {
      const n = name.trim();
      if (!n) throw new Error("Nama kategori wajib diisi");
      if (db.categories.some((c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase()))
        throw new Error(`Kategori "${n}" sudah ada`);
      const c = db.categories.find((x) => x.id === id);
      if (c) c.name = n;
    },

    async deleteCategory(id: string): Promise<void> {
      for (const p of db.products) if (p.categoryId === id) p.categoryId = null;
      db.categories = db.categories.filter((c) => c.id !== id);
    },

    async listCatalog(): Promise<ProductWithVariants[]> {
      return db.products
        .map((p) => {
          const cat = db.categories.find((c) => c.id === p.categoryId);
          const variants = db.variants
            .filter((v) => v.productId === p.id && !v.isArchived)
            .map((v) => variantRow(v))
            .sort((a, b) => a.variantName.localeCompare(b.variantName));
          const units = db.productUnits
            .filter((u) => u.productId === p.id && u.isActive)
            .sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0) || a.factor - b.factor)
            .map((u) => ({ id: u.id, name: u.name, factor: u.factor, isBase: u.isBase }));
          return {
            id: p.id,
            name: p.name,
            categoryId: p.categoryId,
            categoryName: cat?.name ?? null,
            unit: p.unit,
            isActive: p.isActive,
            variants,
            units,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async findVariantByCode(raw): Promise<VariantRow | null> {
      const code = raw.trim();
      if (!code) return null;
      const activeProduct = (pid: string) =>
        db.products.some((p) => p.id === pid && p.isActive);
      const bc = db.barcodes.find((b) => b.code === code);
      if (bc) {
        const v = db.variants.find((x) => x.id === bc.variantId && x.isActive && !x.isArchived);
        if (v && activeProduct(v.productId)) return variantRow(v);
      }
      const lower = code.toLowerCase();
      const v = db.variants.find((x) => {
        if (!x.isActive || x.isArchived || !activeProduct(x.productId)) return false;
        const p = db.products.find((pp) => pp.id === x.productId);
        return (
          x.sku === code ||
          x.name.toLowerCase().includes(lower) ||
          (p?.name.toLowerCase().includes(lower) ?? false)
        );
      });
      return v ? variantRow(v) : null;
    },

    async createVariant(productId, input: NewVariantInput): Promise<string> {
      const name = input.name.trim() || "Default";
      if (input.costPrice < 0 || input.sellPrice < 0)
        throw new Error("Harga tidak boleh negatif");
      if (!db.products.some((p) => p.id === productId))
        throw new Error("Produk tidak ditemukan");
      const sku = input.sku?.trim() || null;
      const barcode = input.barcode?.trim() || null;
      if (sku && db.variants.some((v) => v.sku === sku))
        throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
      if (barcode && db.barcodes.some((b) => b.code === barcode))
        throw new Error(`Barcode "${barcode}" sudah dipakai`);
      const variant: ProductVariant = {
        id: uid(),
        productId,
        name,
        sku,
        costPrice: Math.round(input.costPrice),
        sellPrice: Math.round(input.sellPrice),
        taxRate: 0,
        isActive: true,
        minStock: Math.max(0, Math.round(input.minStock ?? 5)),
        isArchived: false,
      };
      db.variants.push(variant);
      if (barcode)
        db.barcodes.push({ id: uid(), code: barcode, productId, variantId: variant.id });
      const opening = Math.round(input.openingStock ?? 0);
      if (opening > 0) {
        db.movements.push({
          id: uid(),
          productId,
          variantId: variant.id,
          warehouseId: DEFAULT_WAREHOUSE_ID,
          type: "OPNAME",
          qty: opening,
          ref: "STOK-AWAL",
          at: new Date().toISOString(),
          userId: null,
        });
      }
      return variant.id;
    },

    async updateVariant(input: UpdateVariantInput): Promise<void> {
      const v = db.variants.find((x) => x.id === input.id);
      if (!v) throw new Error("Varian tidak ditemukan");
      if (input.name !== undefined && input.name.trim()) v.name = input.name.trim();
      if (input.costPrice !== undefined) v.costPrice = Math.round(Math.max(0, input.costPrice));
      if (input.sellPrice !== undefined) v.sellPrice = Math.round(Math.max(0, input.sellPrice));
      if (input.isActive !== undefined) v.isActive = input.isActive;
      if (input.minStock !== undefined) v.minStock = Math.max(0, Math.round(input.minStock));
      if (input.sku !== undefined) {
        const sku = input.sku?.trim() || null;
        if (sku && db.variants.some((x) => x.id !== v.id && x.sku === sku))
          throw new Error(`SKU "${sku}" sudah dipakai varian lain`);
        v.sku = sku;
      }
      if (input.barcode !== undefined) {
        const barcode = input.barcode?.trim() || null;
        if (barcode && db.barcodes.some((b) => b.code === barcode && b.variantId !== v.id))
          throw new Error(`Barcode "${barcode}" sudah dipakai`);
        db.barcodes = db.barcodes.filter((b) => b.variantId !== v.id);
        if (barcode)
          db.barcodes.push({ id: uid(), code: barcode, productId: v.productId, variantId: v.id });
      }
    },

    async deleteVariant(id: string): Promise<void> {
      const v = db.variants.find((x) => x.id === id && !x.isArchived);
      if (!v) throw new Error("Varian tidak ditemukan");
      const count = db.variants.filter(
        (x) => x.productId === v.productId && !x.isArchived,
      ).length;
      if (count <= 1) throw new Error("Produk harus punya minimal 1 varian aktif");
      // Pernah dipakai (terjual / ada pergerakan) → arsipkan agar riwayat utuh;
      // bila belum tersentuh → hapus bersih.
      const used =
        db.saleItems.some((si) => si.variantId === id) ||
        db.movements.some((m) => m.variantId === id);
      db.barcodes = db.barcodes.filter((b) => b.variantId !== id); // bebaskan barcode
      if (used) {
        v.isArchived = true;
        v.isActive = false;
      } else {
        db.movements = db.movements.filter((m) => m.variantId !== id);
        db.variants = db.variants.filter((x) => x.id !== id);
      }
    },

    async listVariantBarcodes(variantId: string): Promise<Barcode[]> {
      return db.barcodes
        .filter((b) => b.variantId === variantId)
        .map((b) => ({ ...b }))
        .sort((a, b) => a.code.localeCompare(b.code));
    },

    async addVariantBarcode(variantId: string, code: string): Promise<string> {
      const c = code.trim();
      if (!c) throw new Error("Barcode wajib diisi");
      const v = db.variants.find((x) => x.id === variantId);
      if (!v) throw new Error("Varian tidak ditemukan");
      if (db.barcodes.some((b) => b.code === c)) throw new Error(`Barcode "${c}" sudah dipakai`);
      const id = uid();
      db.barcodes.push({ id, code: c, productId: v.productId, variantId });
      return id;
    },

    async removeVariantBarcode(id: string): Promise<void> {
      db.barcodes = db.barcodes.filter((b) => b.id !== id);
    },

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
      const w: Warehouse = { id: uid(), name: n, isDefault: false, isActive: true };
      db.warehouses.push(w);
      return w.id;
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
      const unit: MockUnit = {
        id: uid(),
        productId,
        name,
        factor,
        isBase: false,
        isActive: true,
      };
      db.productUnits.push(unit);
      return unit.id;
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
      const g: CustomerGroup = { id: uid(), name: n, isDefault: false, isActive: true };
      db.customerGroups.push(g);
      return g.id;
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
      const shortages: string[] = [];
      for (const [vid, n] of need) {
        if (!db.variants.some((v) => v.id === vid))
          throw new Error(`Varian "${n.name}" tidak ditemukan`);
        const stock = variantStockOf(vid);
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

      const sale: MockSale = {
        id: uid(),
        number,
        at: now.toISOString(),
        cashierId: input.cashierId ?? null,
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
          warehouseId: DEFAULT_WAREHOUSE_ID,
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
      const totals = calcTotals(input.items);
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

    // ---- Shift / sesi kas ----
    async openCashSession(input: OpenCashSessionInput): Promise<string> {
      if (db.cashSessions.some((s) => s.status === "OPEN"))
        throw new Error("Masih ada shift terbuka. Tutup dulu sebelum membuka yang baru.");
      const id = uid();
      db.cashSessions.push({
        id,
        openedAt: new Date().toISOString(),
        openedBy: input.userId ?? null,
        openingFloat: Math.max(0, Math.round(input.openingFloat || 0)),
        closedAt: null,
        closedBy: null,
        countedCash: null,
        expectedCash: null,
        status: "OPEN",
        note: input.note ?? null,
      });
      return id;
    },

    async getActiveCashSession(): Promise<CashSessionSummary | null> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      return s ? mockCashSummary(db, s) : null;
    },

    async addCashMovement(input: AddCashMovementInput): Promise<void> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      if (!s) throw new Error("Belum ada shift terbuka");
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      db.cashMovements.push({
        id: uid(),
        sessionId: s.id,
        at: new Date().toISOString(),
        type: input.type,
        amount: amt,
        note: input.note ?? null,
        userId: input.userId ?? null,
      });
    },

    async closeCashSession(input: CloseCashSessionInput): Promise<void> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      if (!s) throw new Error("Belum ada shift terbuka");
      const summary = mockCashSummary(db, s);
      s.status = "CLOSED";
      s.closedAt = new Date().toISOString();
      s.closedBy = input.userId ?? null;
      s.countedCash = Math.max(0, Math.round(input.countedCash || 0));
      s.expectedCash = summary.expectedCash;
      if (input.note) s.note = input.note;
    },

    async listCashSessions(limit = 50): Promise<CashSession[]> {
      return db.cashSessions
        .slice()
        .sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime())
        .slice(0, limit)
        .map((s) => mockCashSummary(db, s).session);
    },

    async getCashSessionSummary(id: string): Promise<CashSessionSummary | null> {
      const s = db.cashSessions.find((x) => x.id === id);
      return s ? mockCashSummary(db, s) : null;
    },

    async backupDatabase(): Promise<void> {
      throw new Error("Cadangan data hanya tersedia di aplikasi desktop");
    },
    async restoreDatabase(): Promise<void> {
      throw new Error("Pulihkan data hanya tersedia di aplikasi desktop");
    },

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

      let total = 0;
      for (const l of lines) {
        const factor = l.unitFactor || 1;
        const baseQty = l.qty * factor;
        const costPerBase = Math.round(l.unitCost / factor);
        const lineTotal = l.unitCost * l.qty;
        total += lineTotal;
        const variant = db.variants.find((v) => v.id === l.variantId)!;
        const product = db.products.find((p) => p.id === variant.productId);
        // Rata-rata bergerak: baca stok terkini (termasuk baris sebelumnya).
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
          warehouseId: DEFAULT_WAREHOUSE_ID,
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

    async getStore() {
      return db.store;
    },

    async setStore(info: StoreInfo) {
      db.store = {
        name: info.name.trim() || "Toko",
        address: info.address?.trim() || undefined,
        phone: info.phone?.trim() || undefined,
      };
      persistSettings();
    },

    async getPrinterConfig() {
      return db.printer;
    },

    async setPrinterConfig(cfg: PrinterConfig | null) {
      db.printer = cfg
        ? {
            host: cfg.host.trim(),
            port: cfg.port || 9100,
            type: cfg.type,
            openDrawer: cfg.openDrawer,
          }
        : null;
      persistSettings();
    },

    async getReceiptConfig() {
      return db.receipt;
    },

    async setReceiptConfig(cfg: ReceiptConfig) {
      db.receipt = mergeReceiptConfig(cfg);
      persistSettings();
    },

    async getPrintPrefs() {
      return db.printPrefs;
    },

    async setPrintPrefs(prefs: PrintPrefs) {
      db.printPrefs = mergePrintPrefs(prefs);
      persistSettings();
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
