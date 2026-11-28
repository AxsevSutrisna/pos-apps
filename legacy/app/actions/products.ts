"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

// ---- Baca: daftar produk + stok real-time (dari ledger StockMovement) ----

export interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  categoryName: string | null;
  costPrice: number;
  sellPrice: number;
  isActive: boolean;
  barcode: string | null;
  stock: number;
}

export async function listProductsWithStock(): Promise<ProductRow[]> {
  const products = await prisma.product.findMany({
    include: { category: true, barcodes: { take: 1, orderBy: { code: "asc" } } },
    orderBy: [{ name: "asc" }],
  });

  // Satu query agregat untuk semua produk (qtyOnHand = SUM(qty) per produk).
  const grouped = await prisma.stockMovement.groupBy({
    by: ["productId"],
    _sum: { qty: true },
  });
  const stockMap = new Map(grouped.map((g) => [g.productId, g._sum.qty ?? 0]));

  return products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    unit: p.unit,
    categoryName: p.category?.name ?? null,
    costPrice: p.costPrice,
    sellPrice: p.sellPrice,
    isActive: p.isActive,
    barcode: p.barcodes[0]?.code ?? null,
    stock: stockMap.get(p.id) ?? 0,
  }));
}

export async function getCategories() {
  return prisma.category.findMany({ orderBy: { name: "asc" } });
}

// ---- Tulis: buat produk baru ----

export interface NewProductInput {
  name: string;
  sku?: string;
  categoryName?: string;
  unit?: string;
  costPrice: number;
  sellPrice: number;
  barcode?: string;
  openingStock?: number;
}

export async function createProduct(input: NewProductInput): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new Error("Nama produk wajib diisi");
  if (input.costPrice < 0 || input.sellPrice < 0)
    throw new Error("Harga tidak boleh negatif");

  const sku = input.sku?.trim() || null;
  const barcode = input.barcode?.trim() || null;

  // Validasi keunikan sebelum insert agar pesan error lebih jelas.
  if (sku) {
    const dup = await prisma.product.findUnique({ where: { sku } });
    if (dup) throw new Error(`SKU "${sku}" sudah dipakai produk lain`);
  }
  if (barcode) {
    const dup = await prisma.barcode.findUnique({ where: { code: barcode } });
    if (dup) throw new Error(`Barcode "${barcode}" sudah dipakai produk lain`);
  }

  // Kategori opsional: cari atau buat berdasarkan nama.
  let categoryId: string | undefined;
  const catName = input.categoryName?.trim();
  if (catName) {
    const cat = await prisma.category.upsert({
      where: { name: catName },
      update: {},
      create: { name: catName },
    });
    categoryId = cat.id;
  }

  const product = await prisma.product.create({
    data: {
      name,
      sku,
      categoryId,
      unit: input.unit?.trim() || "pcs",
      costPrice: Math.round(input.costPrice),
      sellPrice: Math.round(input.sellPrice),
      barcodes: barcode ? { create: [{ code: barcode }] } : undefined,
    },
  });

  // Stok awal → dibukukan sebagai OPNAME agar punya jejak di ledger.
  const opening = Math.round(input.openingStock ?? 0);
  if (opening > 0) {
    await prisma.stockMovement.create({
      data: { productId: product.id, type: "OPNAME", qty: opening, ref: "STOK-AWAL" },
    });
  }

  revalidatePath("/produk");
  return product.id;
}

// ---- Tulis: sesuaikan stok (opname/penyesuaian manual) ----

/**
 * delta = selisih terhadap stok sekarang (boleh negatif). Dibukukan sebagai
 * ADJUSTMENT di ledger — stok tidak pernah ditimpa, selalu ditambah mutasi.
 */
export async function adjustStock(
  productId: string,
  delta: number,
  note?: string,
): Promise<void> {
  const d = Math.round(delta);
  if (!Number.isFinite(d) || d === 0)
    throw new Error("Jumlah penyesuaian tidak boleh nol");

  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw new Error("Produk tidak ditemukan");

  await prisma.stockMovement.create({
    data: {
      productId,
      type: "ADJUSTMENT",
      qty: d,
      ref: note?.trim() || "Penyesuaian manual",
    },
  });

  revalidatePath("/produk");
}
