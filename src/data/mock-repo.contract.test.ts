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

describe("Repo contract / multi-gudang & batch penerimaan (QW-7)", () => {
  // Stok satu varian pada satu gudang (lewat katalog ter-filter gudang).
  async function stockAt(variantId: string, warehouseId: string): Promise<number> {
    const cat = await repo.listCatalog(warehouseId);
    return cat.flatMap((p) => p.variants).find((v) => v.id === variantId)?.stock ?? 0;
  }

  it("penerimaan & penjualan di gudang non-default hanya memengaruhi gudang itu", async () => {
    const defId = (await repo.listWarehouses()).find((w) => w.isDefault)!.id;
    const whId = await repo.createWarehouse(uniq("Gudang"));
    const { variant } = await seedVariant({ stock: 0 });

    await repo.createPurchase({
      warehouseId: whId,
      items: [
        { variantId: variant.id, qty: 10, unitName: variant.unit, unitFactor: 1, unitCost: 2_000 },
      ],
    });
    expect(await stockAt(variant.id, whId)).toBe(10);
    expect(await stockAt(variant.id, defId)).toBe(0);

    await repo.createSale({
      warehouseId: whId,
      items: [newLine(variant, 3, 5_000)],
      payments: [{ method: "CASH", amount: 15_000 }],
    });
    expect(await stockAt(variant.id, whId)).toBe(7);
    expect(await stockAt(variant.id, defId)).toBe(0);
    const sw = await repo.stockByWarehouse(whId);
    expect(sw.find((x) => x.variantId === variant.id)?.stock).toBe(7);
  });

  it("penjualan di gudang kosong ditolak walau gudang lain berstok", async () => {
    const whId = await repo.createWarehouse(uniq("Gudang"));
    const { variant } = await seedVariant({ stock: 50 }); // stok ada di gudang default
    await expect(
      repo.createSale({
        warehouseId: whId,
        items: [newLine(variant, 1, 5_000)],
        payments: [{ method: "CASH", amount: 5_000 }],
      }),
    ).rejects.toThrow(/stok tidak cukup/i);
  });

  it("penerimaan dengan batchNo/expiryDate otomatis membuat StockBatch", async () => {
    const { variant } = await seedVariant({ stock: 0 });
    await repo.createPurchase({
      items: [
        {
          variantId: variant.id,
          qty: 6,
          unitName: variant.unit,
          unitFactor: 1,
          unitCost: 1_000,
          batchNo: "BATCH-1",
          expiryDate: "2027-01-31",
        },
        // Baris tanpa batch/kedaluwarsa → tidak membuat StockBatch.
        { variantId: variant.id, qty: 4, unitName: variant.unit, unitFactor: 1, unitCost: 1_000 },
      ],
    });
    const batches = await repo.listBatches({ variantId: variant.id });
    expect(batches).toHaveLength(1);
    expect(batches[0].batchNo).toBe("BATCH-1");
    expect(batches[0].expiryDate).toBe("2027-01-31");
    expect(batches[0].qty).toBe(6);
  });

  it("sisa batch (FEFO) berkurang saat stok terjual, qty terima tetap", async () => {
    const { variant } = await seedVariant({ stock: 0, sell: 5_000 });
    await repo.createPurchase({
      items: [
        {
          variantId: variant.id,
          qty: 10,
          unitName: variant.unit,
          unitFactor: 1,
          unitCost: 1_000,
          batchNo: "B1",
          expiryDate: "2027-03-01",
        },
      ],
    });
    let [batch] = await repo.listBatches({ variantId: variant.id });
    expect(batch.qty).toBe(10);
    expect(batch.remaining).toBe(10);

    await repo.createSale({
      items: [newLine(variant, 7, 5_000)],
      payments: [{ method: "CASH", amount: 35_000 }],
    });
    [batch] = await repo.listBatches({ variantId: variant.id });
    expect(batch.qty).toBe(10); // catatan penerimaan tetap
    expect(batch.remaining).toBe(3); // 10 − 7 terjual (FEFO)
  });
});

describe("Repo contract / hutang supplier (accounts payable)", () => {
  it("pembelian kredit mencatat hutang sebesar sisa setelah DP", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("PT Grosir") });
    const { variant } = await seedVariant({ stock: 0 });
    await repo.createPurchase({
      supplierId,
      paymentType: "CREDIT",
      downPayment: 5_000,
      dueDate: "2027-02-01",
      items: [
        { variantId: variant.id, qty: 10, unitName: variant.unit, unitFactor: 1, unitCost: 3_000 },
      ],
    });
    const payables = await repo.listPayables({ supplierId });
    expect(payables).toHaveLength(1);
    expect(payables[0].amount).toBe(25_000); // 30.000 total − 5.000 DP
    expect(payables[0].remaining).toBe(25_000);
    expect(payables[0].dueDate).toBe("2027-02-01");
    expect(payables[0].status).toBe("OPEN");
  });

  it("pembelian tunai tidak membuat hutang", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("PT Tunai") });
    const { variant } = await seedVariant({ stock: 0 });
    await repo.createPurchase({
      supplierId,
      items: [
        { variantId: variant.id, qty: 5, unitName: variant.unit, unitFactor: 1, unitCost: 2_000 },
      ],
    });
    expect(await repo.listPayables({ supplierId })).toHaveLength(0);
  });

  it("pembelian kredit tanpa supplier ditolak & tidak menambah stok", async () => {
    const { variant, barcode } = await seedVariant({ stock: 0 });
    await expect(
      repo.createPurchase({
        paymentType: "CREDIT",
        items: [
          { variantId: variant.id, qty: 4, unitName: variant.unit, unitFactor: 1, unitCost: 1_000 },
        ],
      }),
    ).rejects.toThrow(/supplier/i);
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(0);
  });

  it("paySupplier mencicil sampai lunas & menolak kelebihan bayar", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("PT Cicil") });
    const { variant } = await seedVariant({ stock: 0 });
    await repo.createPurchase({
      supplierId,
      paymentType: "CREDIT",
      items: [
        { variantId: variant.id, qty: 10, unitName: variant.unit, unitFactor: 1, unitCost: 2_000 },
      ],
    });
    const [pb] = await repo.listPayables({ supplierId, status: "OPEN" });
    expect(pb.remaining).toBe(20_000);

    await repo.paySupplier({ payableId: pb.id, amount: 8_000, method: "CASH" });
    const [afterPartial] = await repo.listPayables({ supplierId });
    expect(afterPartial.remaining).toBe(12_000);
    expect(afterPartial.status).toBe("OPEN");
    expect(await repo.listPayablePayments(pb.id)).toHaveLength(1);

    await expect(
      repo.paySupplier({ payableId: pb.id, amount: 99_000, method: "CASH" }),
    ).rejects.toThrow(/melebihi/i);

    await repo.paySupplier({ payableId: pb.id, amount: 12_000, method: "QRIS" });
    const [done] = await repo.listPayables({ supplierId });
    expect(done.remaining).toBe(0);
    expect(done.status).toBe("PAID");
  });
});

describe("Repo contract / stok mati (slow-moving)", () => {
  it("menandai barang berstok yang tidak terjual & mengecualikan yang baru laku", async () => {
    const { variant: dead } = await seedVariant({ stock: 8, cost: 2_000 });
    const { variant: sold } = await seedVariant({ stock: 8, cost: 2_000 });
    // 'sold' baru saja terjual → tidak dianggap mati.
    await repo.createSale({
      items: [newLine(sold, 1, 5_000)],
      payments: [{ method: "CASH", amount: 5_000 }],
    });

    const list = await repo.listDeadStock({ days: 30 });
    const ids = list.map((r) => r.variantId);
    expect(ids).toContain(dead.id);
    expect(ids).not.toContain(sold.id);

    const row = list.find((r) => r.variantId === dead.id)!;
    expect(row.daysSinceSold).toBeNull(); // belum pernah terjual
    expect(row.stockValue).toBe(8 * 2_000);
  });

  it("mengabaikan varian tanpa stok", async () => {
    const { variant } = await seedVariant({ stock: 0 });
    const list = await repo.listDeadStock({ days: 30 });
    expect(list.map((r) => r.variantId)).not.toContain(variant.id);
  });
});

describe("Repo contract / jejak audit & persetujuan manajer", () => {
  it("logAudit mencatat & listAuditLogs memfilter per aksi", async () => {
    await repo.logAudit({
      userName: "Kasir 1",
      action: "VOID_SALE",
      detail: "INV-1",
      refType: "SALE",
      refId: "s1",
    });
    await repo.logAudit({ userName: "Kasir 1", action: "CASH_OUT", detail: "beli galon" });

    expect(await repo.listAuditLogs()).toHaveLength(2);
    const voids = await repo.listAuditLogs({ action: "VOID_SALE" });
    expect(voids).toHaveLength(1);
    expect(voids[0].detail).toBe("INV-1");
    expect(voids[0].approvedBy).toBeNull();
  });

  it("verifyManagerPin menerima manajer, menolak kasir & PIN salah", async () => {
    expect((await repo.verifyManagerPin("1234"))?.name).toBe("Pemilik Toko"); // Owner: pengaturan.manage
    expect((await repo.verifyManagerPin("4321"))?.name).toBe("Super Admin"); // Superadmin
    expect(await repo.verifyManagerPin("0000")).toBeNull(); // Kasir (pos.use saja)
    expect(await repo.verifyManagerPin("1111")).toBeNull(); // Admin (tanpa pengaturan.manage)
    expect(await repo.verifyManagerPin("9999")).toBeNull(); // PIN salah
  });
});

describe("Repo contract / promo & voucher", () => {
  it("CRUD promo + filter activeOnly", async () => {
    const id = await repo.createPromo({
      name: "Diskon 10%",
      kind: "ORDER_PERCENT",
      value: 10,
      minSpend: 50_000,
    });
    const created = (await repo.listPromos()).find((x) => x.id === id)!;
    expect(created.name).toBe("Diskon 10%");
    expect(created.value).toBe(10);
    expect(created.minSpend).toBe(50_000);
    expect(created.isActive).toBe(true);
    expect(created.daysOfWeek).toEqual([]);
    expect(created.code).toBeNull();

    await repo.updatePromo({ id, isActive: false, daysOfWeek: [1, 2], code: "HEMAT" });
    expect((await repo.listPromos({ activeOnly: true })).some((x) => x.id === id)).toBe(false);
    const updated = (await repo.listPromos()).find((x) => x.id === id)!;
    expect(updated.isActive).toBe(false);
    expect(updated.daysOfWeek).toEqual([1, 2]);
    expect(updated.code).toBe("HEMAT");

    await repo.deletePromo(id);
    expect((await repo.listPromos()).some((x) => x.id === id)).toBe(false);
  });

  it("menolak nilai promo nol/negatif", async () => {
    await expect(
      repo.createPromo({ name: "X", kind: "ORDER_AMOUNT", value: 0 }),
    ).rejects.toThrow(/nol/i);
  });

  it("BXGY menyimpan field beli/dapat & menolak tanpa varian", async () => {
    const { variant: a } = await seedVariant();
    const { variant: b } = await seedVariant();
    const id = await repo.createPromo({
      name: "Beli 2 Gratis 1",
      kind: "BUY_X_GET_Y",
      value: 0,
      buyVariantId: a.id,
      buyQty: 2,
      getVariantId: b.id,
      getQty: 1,
      getDiscountPct: 100,
    });
    const p = (await repo.listPromos()).find((x) => x.id === id)!;
    expect(p.kind).toBe("BUY_X_GET_Y");
    expect(p.buyVariantId).toBe(a.id);
    expect(p.buyQty).toBe(2);
    expect(p.getVariantId).toBe(b.id);
    expect(p.getQty).toBe(1);
    expect(p.getDiscountPct).toBe(100);

    await expect(
      repo.createPromo({ name: "BXGY tanpa varian", kind: "BUY_X_GET_Y", value: 0, buyQty: 2, getQty: 1 }),
    ).rejects.toThrow(/barang|varian/i);
  });
});

describe("Repo contract / konsinyasi (titip jual)", () => {
  it("terima titipan menambah stok tanpa hutang; settlement kembalikan sisa & tagih terjual", async () => {
    const supplierId = await repo.createSupplier({ name: uniq("Consignor") });
    const { variant, barcode } = await seedVariant({ stock: 0, cost: 0 });

    const { id } = await repo.createConsignment({
      supplierId,
      items: [{ variantId: variant.id, qty: 10, unitPrice: 3_000 }],
    });
    expect((await repo.findVariantByCode(barcode))?.stock).toBe(10);
    expect(await repo.listPayables({ supplierId })).toHaveLength(0); // belum ada hutang saat terima

    const open = await repo.listConsignments({ status: "OPEN" });
    expect(open.find((c) => c.id === id)?.estValue).toBe(30_000);

    const detail = await repo.getConsignment(id);
    const itemId = detail!.items[0].id;

    await repo.settleConsignment({ id, returns: [{ itemId, returnedQty: 4 }] });

    expect((await repo.findVariantByCode(barcode))?.stock).toBe(6); // 4 dikembalikan
    const settled = await repo.getConsignment(id);
    expect(settled?.status).toBe("SETTLED");
    expect(settled?.items[0].qtySold).toBe(6);
    expect(settled?.items[0].qtyReturned).toBe(4);

    const payables = await repo.listPayables({ supplierId });
    expect(payables).toHaveLength(1);
    expect(payables[0].amount).toBe(18_000); // 6 terjual × 3.000
  });

  it("createConsignment menolak tanpa consignor", async () => {
    const { variant } = await seedVariant({ stock: 0 });
    await expect(
      repo.createConsignment({ supplierId: "", items: [{ variantId: variant.id, qty: 1, unitPrice: 1000 }] }),
    ).rejects.toThrow(/consignor/i);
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
