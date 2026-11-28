"use server";

import { prisma } from "@/lib/prisma";
import { calcTotals, changeFor, lineTotal, type CartLine } from "@/lib/pos/cart";
import { invoiceNumber } from "@/lib/format";
import { printReceipt, type PrinterConfig } from "@/lib/print/receipt";

// ---- Pencarian produk (scan barcode / cari nama-SKU) ----

export async function findProductByCode(raw: string) {
  const code = raw.trim();
  if (!code) return null;

  // 1) cocokkan barcode persis
  const byBarcode = await prisma.barcode.findUnique({
    where: { code },
    include: { product: true },
  });
  if (byBarcode?.product?.isActive) return byBarcode.product;

  // 2) fallback: SKU persis atau nama mengandung kata kunci
  return prisma.product.findFirst({
    where: {
      isActive: true,
      OR: [{ sku: code }, { name: { contains: code } }],
    },
    orderBy: { name: "asc" },
  });
}

// ---- Stok tersedia (dari ledger) ----

export async function getStockOnHand(productId: string): Promise<number> {
  const agg = await prisma.stockMovement.aggregate({
    where: { productId },
    _sum: { qty: true },
  });
  return agg._sum.qty ?? 0;
}

// ---- Buat transaksi ----

export interface SaleItemInput extends CartLine {}
export interface PaymentInput {
  method: "CASH" | "QRIS" | "CARD";
  amount: number;
}
export interface CreateSaleInput {
  items: SaleItemInput[];
  orderDiscount?: number;
  payments: PaymentInput[];
  cashierId?: string;
  note?: string;
}

async function nextSequenceToday(): Promise<number> {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const count = await prisma.sale.count({ where: { at: { gte: start } } });
  return count + 1;
}

export async function createSale(input: CreateSaleInput) {
  if (!input.items.length) throw new Error("Keranjang kosong");

  // Hitung ulang total DI SERVER (jangan percaya angka dari klien).
  const totals = calcTotals(input.items, input.orderDiscount ?? 0);
  const paid = input.payments.reduce((s, p) => s + p.amount, 0);
  if (paid < totals.total) throw new Error("Pembayaran kurang dari total");
  const change = changeFor(totals.total, paid);
  const number = invoiceNumber(new Date(), await nextSequenceToday());

  const sale = await prisma.$transaction(async (tx) => {
    const created = await tx.sale.create({
      data: {
        number,
        cashierId: input.cashierId,
        status: "COMPLETED",
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid,
        change,
        note: input.note,
        items: {
          create: input.items.map((l) => ({
            productId: l.productId,
            name: l.name,
            qty: l.qty,
            price: l.price,
            discount: l.discount ?? 0,
            lineTotal: lineTotal(l),
          })),
        },
        payments: {
          create: input.payments.map((p) => ({
            method: p.method,
            amount: p.amount,
          })),
        },
      },
      include: { items: true, payments: true },
    });

    // Kurangi stok lewat ledger (keluar = negatif).
    for (const l of input.items) {
      await tx.stockMovement.create({
        data: {
          productId: l.productId,
          type: "SALE",
          qty: -l.qty,
          ref: created.number,
          userId: input.cashierId,
        },
      });
    }

    return created;
  });

  return sale;
}

// ---- Cetak struk untuk nota yang sudah tersimpan (boleh diulang) ----

function readSetting<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export async function printSale(saleId: string): Promise<void> {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { items: true, payments: true, cashier: true },
  });
  if (!sale) throw new Error("Nota tidak ditemukan");

  const settings = await prisma.setting.findMany({
    where: { key: { in: ["store", "printer"] } },
  });
  const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));

  const store = readSetting(map.store, {
    name: "Toko Saya",
    address: "",
    phone: "",
  });
  const printer = readSetting<PrinterConfig | null>(map.printer, null);
  if (!printer?.host) {
    throw new Error("Printer belum dikonfigurasi (Pengaturan → Printer)");
  }

  await printReceipt(
    {
      store,
      number: sale.number,
      at: sale.at,
      cashier: sale.cashier?.name,
      items: sale.items.map((i) => ({
        name: i.name,
        qty: i.qty,
        price: i.price,
        lineTotal: i.lineTotal,
      })),
      subtotal: sale.subtotal,
      discount: sale.discount,
      tax: sale.tax,
      total: sale.total,
      payments: sale.payments.map((p) => ({ method: p.method, amount: p.amount })),
      paid: sale.paid,
      change: sale.change,
    },
    printer,
  );
}
