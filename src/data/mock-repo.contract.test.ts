import { beforeEach, describe, expect, it } from "vitest";
import { createMockRepo } from "./mock-repo";
import type { Repo } from "./repo";
import type { CartLine } from "@/domain/cart";
import type { VariantRow } from "@/domain/types";

/**
 * Contract test untuk implementasi `Repo`. Saat ini dijalankan terhadap MockRepo
 * (in-memory, aman di Node). Test ini menjadi jaring pengaman saat file repo
 * dipecah/di-refactor: perilaku method yang diuji tidak boleh berubah.
 *
 * Catatan: MockRepo meng-seed katalog + transaksi contoh; setiap test memakai
 * instance baru (beforeEach) agar terisolasi.
 */

let repo: Repo;

beforeEach(() => {
  repo = createMockRepo();
});

let seq = 0;
function uniq(prefix: string) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

/** Buat produk + varian default, kembalikan varian (sudah berstok) & barcode. */
async function seedVariant(opts?: { stock?: number; cost?: number; sell?: number }) {
  const barcode = uniq("BC");
  const productId = await repo.createProduct({
    name: uniq("Produk"),
    sku: uniq("SKU"),
    barcode,
    costPrice: opts?.cost ?? 4_000,
    sellPrice: opts?.sell ?? 6_000,
    openingStock: opts?.stock ?? 50,
  });
  const variant = await repo.findVariantByCode(barcode);
  if (!variant) throw new Error("varian hasil seed tidak ditemukan");
  return { productId, variant, barcode };
}

function newLine(v: VariantRow, qty: number, price = v.sellPrice): CartLine {
  return {
    productId: v.productId,
    variantId: v.id,
    name: v.productName,
    price,
    qty,
    unitName: v.unit,
    unitFactor: 1,
  };
}

describe("Repo contract / RBAC & auth", () => {
  it("login memvalidasi PIN dan mengembalikan permission efektif", async () => {
    const owner = await repo.login("owner", "1234");
    expect(owner?.roleName).toBe("Owner");
    expect(owner?.permissions).toContain("pos.use");
    expect(await repo.login("owner", "salah")).toBeNull();
  });

  it("superadmin bypass (permissions kosong, isSuperadmin true)", async () => {
    const sa = await repo.login("superadmin", "4321");
    expect(sa?.isSuperadmin).toBe(true);
    expect(sa?.permissions).toEqual([]);
  });

  it("CRUD peran kustom", async () => {
    const id = await repo.createRole({ name: "Gudang", permissions: ["produk.view"] });
    await repo.updateRole(id, { name: "Gudang Pusat", permissions: ["produk.view", "produk.manage"] });
    const roles = await repo.listRoles();
    const role = roles.find((r) => r.id === id);
    expect(role?.name).toBe("Gudang Pusat");
    expect(role?.permissions).toContain("produk.manage");
    await repo.deleteRole(id);
    expect((await repo.listRoles()).some((r) => r.id === id)).toBe(false);
  });
});

describe("Repo contract / katalog & varian", () => {
  it("createProduct membuat varian default berstok + barcode", async () => {
    const { productId, variant, barcode } = await seedVariant({ stock: 12 });
    expect(variant.productId).toBe(productId);
    expect(variant.stock).toBe(12);
    expect(variant.barcode).toBe(barcode);
    const found = await repo.findVariantByCode(barcode);
    expect(found?.id).toBe(variant.id);
  });

  it("createProduct menolak SKU duplikat", async () => {
    const sku = uniq("DUP");
    await repo.createProduct({ name: "A", sku, costPrice: 0, sellPrice: 0 });
    await expect(
      repo.createProduct({ name: "B", sku, costPrice: 0, sellPrice: 0 }),
    ).rejects.toThrow(/SKU/);
  });

  it("createProductWithVariants membuat banyak varian", async () => {
    const bcMerah = uniq("M");
    const bcBiru = uniq("B");
    const pid = await repo.createProductWithVariants({
      name: uniq("Kaos"),
      variants: [
        { name: "Merah", sku: uniq("KM"), barcode: bcMerah, costPrice: 1_000, sellPrice: 2_000, openingStock: 3 },
        { name: "Biru", sku: uniq("KB"), barcode: bcBiru, costPrice: 1_000, sellPrice: 2_000, openingStock: 4 },
      ],
    });
    expect(pid).toBeTruthy();
    expect((await repo.findVariantByCode(bcMerah))?.stock).toBe(3);
    expect((await repo.findVariantByCode(bcBiru))?.stock).toBe(4);
  });

  it("adjustVariantStock mencatat mutasi ledger", async () => {
    const { variant, barcode } = await seedVariant({ stock: 10 });
    await repo.adjustVariantStock(variant.id, -3, "uji", "rusak");
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(7);
  });

  it("CRUD kategori", async () => {
    const id = await repo.createCategory(uniq("Kat"));
    await repo.updateCategory(id, uniq("KatBaru"));
    expect((await repo.listCategories()).some((c) => c.id === id)).toBe(true);
    await repo.deleteCategory(id);
    expect((await repo.listCategories()).some((c) => c.id === id)).toBe(false);
  });

  it("barcode tambahan per varian", async () => {
    const { variant } = await seedVariant();
    const code = uniq("EXT");
    const id = await repo.addVariantBarcode(variant.id, code);
    expect((await repo.listVariantBarcodes(variant.id)).some((b) => b.id === id)).toBe(true);
    await repo.removeVariantBarcode(id);
    expect((await repo.listVariantBarcodes(variant.id)).some((b) => b.id === id)).toBe(false);
  });
});

describe("Repo contract / penjualan", () => {
  it("createSale mengurangi stok & mengembalikan nomor nota", async () => {
    const { variant, barcode } = await seedVariant({ stock: 10 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 20_000 }],
    });
    expect(sale.number).toMatch(/^INV-\d{8}-\d{4}$/);
    expect(sale.status).toBe("COMPLETED");
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(8);
    const detail = await repo.getSaleDetail(sale.id);
    expect(detail?.items[0].qty).toBe(2);
    expect((await repo.listSales()).some((s) => s.id === sale.id)).toBe(true);
  });

  it("createSale menolak oversell", async () => {
    const { variant } = await seedVariant({ stock: 2 });
    await expect(
      repo.createSale({ items: [newLine(variant, 99)], payments: [{ method: "CASH", amount: 0 }] }),
    ).rejects.toThrow(/Stok tidak cukup/);
  });

  it("createSale tanpa pelanggan menolak kurang bayar (kredit)", async () => {
    const { variant } = await seedVariant({ stock: 5, sell: 10_000 });
    await expect(
      repo.createSale({ items: [newLine(variant, 1)], payments: [{ method: "CASH", amount: 1_000 }] }),
    ).rejects.toThrow(/piutang/);
  });

  it("voidSale mengembalikan stok & mengubah status", async () => {
    const { variant, barcode } = await seedVariant({ stock: 10 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 20_000 }],
    });
    await repo.voidSale(sale.id, "uji");
    expect((await repo.getSaleDetail(sale.id))?.status).toBe("VOID");
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(10);
  });

  it("createSaleReturn membuat nota RETURNED & stok kembali sebagian", async () => {
    const { variant, barcode } = await seedVariant({ stock: 10, sell: 10_000 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 50_000 }],
    });
    const detail = await repo.getSaleDetail(sale.id);
    const itemId = detail!.items[0].id;
    const ret = await repo.createSaleReturn({
      originalSaleId: sale.id,
      items: [{ saleItemId: itemId, qty: 1 }],
      method: "CASH",
    });
    expect(ret.total).toBeLessThan(0);
    expect((await repo.getSaleDetail(ret.id))?.status).toBe("RETURNED");
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(9);
  });

  it("tahan transaksi (hold) lalu panggil kembali (termasuk orderDiscount)", async () => {
    const { variant } = await seedVariant({ sell: 10_000 });
    const id = await repo.holdSale({
      label: "Meja 1",
      groupId: "grp-umum",
      orderDiscount: 2_500,
      items: [newLine(variant, 2)],
    });
    const list = await repo.listHeldSales();
    const row = list.find((h) => h.id === id);
    expect(row?.total).toBe(17_500);
    const held = await repo.getHeldSale(id);
    expect(held?.lines).toHaveLength(1);
    expect(held?.orderDiscount).toBe(2_500);
    await repo.deleteHeldSale(id);
    expect(await repo.getHeldSale(id)).toBeNull();
  });

  it("createSale menghitung orderDiscount dengan benar", async () => {
    const { variant } = await seedVariant({ stock: 10, sell: 15_000 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      orderDiscount: 5_000,
      payments: [{ method: "CASH", amount: 30_000 }],
    });
    expect(sale.subtotal).toBe(30_000);
    expect(sale.discount).toBe(5_000);
    expect(sale.total).toBe(25_000);
    expect(sale.change).toBe(5_000);
  });

  it("createSale menolak keranjang kosong", async () => {
    await expect(repo.createSale({ items: [], payments: [] })).rejects.toThrow(/kosong/i);
  });

  it("createSaleReturn menolak qty melebihi sisa", async () => {
    const { variant } = await seedVariant({ stock: 10, sell: 10_000 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 50_000 }],
    });
    const detail = await repo.getSaleDetail(sale.id);
    await expect(
      repo.createSaleReturn({
        originalSaleId: sale.id,
        items: [{ saleItemId: detail!.items[0].id, qty: 5 }],
        method: "CASH",
      }),
    ).rejects.toThrow(/melebihi/i);
  });
});

describe("Repo contract / shift kas", () => {
  it("buka → kas masuk → tutup dengan variance 0", async () => {
    const id = await repo.openCashSession({ openingFloat: 50_000 });
    const open = await repo.getActiveCashSession();
    expect(open?.session.id).toBe(id);
    expect(open!.expectedCash).toBeGreaterThanOrEqual(50_000);

    await expect(repo.openCashSession({ openingFloat: 0 })).rejects.toThrow(/shift terbuka/);

    await repo.addCashMovement({ type: "CASH_IN", amount: 5_000 });
    const expected = (await repo.getActiveCashSession())!.expectedCash;
    await repo.closeCashSession({ countedCash: expected });

    const closed = await repo.getCashSessionSummary(id);
    expect(closed?.session.status).toBe("CLOSED");
    expect(closed?.variance).toBe(0);
    expect(await repo.getActiveCashSession()).toBeNull();
  });
});

describe("Repo contract / pelanggan, piutang, pengeluaran", () => {
  it("penjualan kredit membuat piutang lalu bisa dilunasi", async () => {
    const customerId = await repo.createCustomer({ name: uniq("Budi") });
    const { variant } = await seedVariant({ stock: 10, sell: 10_000 });
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 5_000 }],
      customerId,
    });
    const recv = await repo.listReceivables({ customerId });
    expect(recv).toHaveLength(1);
    expect(recv[0].remaining).toBe(sale.total - 5_000);

    await repo.payReceivable({ receivableId: recv[0].id, amount: recv[0].remaining, method: "CASH" });
    const recv2 = await repo.listReceivables({ customerId });
    expect(recv2[0].status).toBe("PAID");
    expect(recv2[0].remaining).toBe(0);
  });

  it("pengeluaran: create, list, total, delete", async () => {
    await repo.createExpense({ amount: 15_000, category: "Listrik" });
    const list = await repo.listExpenses({});
    expect(list.some((e) => e.amount === 15_000)).toBe(true);
    const total = await repo.expensesTotal(
      new Date(Date.now() - 86_400_000).toISOString(),
      new Date(Date.now() + 86_400_000).toISOString(),
    );
    expect(total).toBe(15_000);
    await repo.deleteExpense(list[0].id);
    expect((await repo.listExpenses({})).length).toBe(0);
  });
});

describe("Repo contract / pembelian", () => {
  it("penerimaan barang menambah stok & menghitung total", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("PT") });
    const { variant, barcode } = await seedVariant({ stock: 0 });
    const purchase = await repo.createPurchase({
      supplierId,
      items: [
        { variantId: variant.id, qty: 10, unitName: variant.unit, unitFactor: 1, unitCost: 3_000 },
      ],
    });
    expect(purchase.total).toBe(30_000);
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(10);
    expect((await repo.listPurchases()).some((p) => p.id === purchase.id)).toBe(true);
  });

  it("purchase order bisa dibuat lalu dibatalkan", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("PT") });
    const { variant } = await seedVariant({ stock: 0 });
    const po = await repo.createPurchaseOrder({
      supplierId,
      items: [
        { variantId: variant.id, qty: 5, unitName: variant.unit, unitFactor: 1, unitCost: 2_000 },
      ],
    });
    expect((await repo.getPurchaseOrder(po.id))?.items).toHaveLength(1);
    await repo.cancelPurchaseOrder(po.id);
    expect((await repo.getPurchaseOrder(po.id))?.status).toBe("CANCELLED");
  });

  it("retur pembelian mengurangi stok & total pembelian jadi neto", async () => {
    const { variant, barcode } = await seedVariant({ stock: 0 });
    const purchase = await repo.createPurchase({
      items: [
        { variantId: variant.id, qty: 10, unitName: variant.unit, unitFactor: 1, unitCost: 3_000 },
      ],
    });
    const ret = await repo.createPurchaseReturn({
      items: [
        { variantId: variant.id, qty: 4, unitName: variant.unit, unitFactor: 1, unitCost: 3_000 },
      ],
    });
    expect(ret.total).toBe(12_000);
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(6);
    expect((await repo.listPurchaseReturns()).some((r) => r.id === ret.id)).toBe(true);
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    expect(await repo.purchasesTotal(from, to)).toBe(purchase.total - ret.total);
  });
});

describe("Repo contract / batch, pengaturan, laporan", () => {
  it("batch kedaluwarsa: tambah, list, hapus", async () => {
    const { variant } = await seedVariant();
    await repo.addStockBatch({ variantId: variant.id, batchNo: "B1", expiryDate: "2026-12-31", qty: 5 });
    const batches = await repo.listBatches({ variantId: variant.id });
    expect(batches).toHaveLength(1);
    await repo.deleteBatch(batches[0].id);
    expect(await repo.listBatches({ variantId: variant.id })).toHaveLength(0);
  });

  it("pengaturan toko & printer tersimpan", async () => {
    await repo.setStore({ name: "Toko Uji" });
    expect((await repo.getStore()).name).toBe("Toko Uji");
    await repo.setPrinterConfig({ host: "127.0.0.1", port: 9100, type: "EPSON", openDrawer: true });
    expect((await repo.getPrinterConfig())?.host).toBe("127.0.0.1");
    expect((await repo.getReceiptConfig()).paperWidth).toBe(32);
  });

  it("pengaturan pajak & shift tersimpan dan taxRate varian diteruskan", async () => {
    await repo.setTaxPrefs({ enabled: true, defaultRatePct: 11, label: "PPN" });
    expect(await repo.getTaxPrefs()).toEqual({ enabled: true, defaultRatePct: 11, label: "PPN" });
    await repo.setShiftPrefs({ requireOpenShift: true });
    expect(await repo.getShiftPrefs()).toEqual({ requireOpenShift: true });

    const bc = uniq("TAX");
    const pid = await repo.createProductWithVariants({
      name: uniq("KenaPajak"),
      variants: [
        { name: "Default", barcode: bc, costPrice: 5_000, sellPrice: 10_000, taxRate: 0.11 },
      ],
    });
    const v1 = await repo.findVariantByCode(bc);
    expect(v1?.taxRate).toBeCloseTo(0.11);
    await repo.updateVariant({ id: v1!.id, taxRate: 0.05 });
    expect((await repo.findVariantByCode(bc))?.taxRate).toBeCloseTo(0.05);
    const bc2 = uniq("TAX2");
    await repo.createVariant(pid, {
      name: "V2",
      barcode: bc2,
      costPrice: 5_000,
      sellPrice: 12_000,
      taxRate: 0.1,
    });
    expect((await repo.findVariantByCode(bc2))?.taxRate).toBeCloseTo(0.1);
  });

  it("laporan menambah revenue & jumlah transaksi setelah penjualan", async () => {
    const { variant } = await seedVariant({ stock: 10, sell: 10_000 });
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const before = await repo.getSalesReport(from, to);
    const sale = await repo.createSale({
      items: [newLine(variant, 2)],
      payments: [{ method: "CASH", amount: 50_000 }],
    });
    const after = await repo.getSalesReport(from, to);
    expect(after.revenue - before.revenue).toBe(sale.total);
    expect(after.salesCount).toBe(before.salesCount + 1);
  });
});
