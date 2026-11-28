// Seed data awal untuk pengembangan & demo.
// Jalankan: npm run db:seed   (butuh schema sudah ter-push: npm run db:push)
//
// Seed ini idempotent: tabel dibersihkan dulu (urutan menghormati relasi),
// lalu diisi ulang — aman dijalankan berkali-kali.

import { PrismaClient } from "@prisma/client";
import { hashPin } from "../lib/auth/pin";

const prisma = new PrismaClient();

// Daftar produk per kategori. Harga dalam Int Rupiah.
// stock = stok awal (dibukukan sebagai StockMovement type OPNAME).
type SeedProduct = {
  name: string;
  sku: string;
  barcode: string;
  cost: number;
  sell: number;
  stock: number;
  unit?: string;
  taxRate?: number;
};

const CATALOG: Record<string, SeedProduct[]> = {
  Minuman: [
    { name: "Air Mineral 600ml", sku: "MNM-001", barcode: "8991001000013", cost: 2000, sell: 3500, stock: 48 },
    { name: "Teh Kotak 300ml", sku: "MNM-002", barcode: "8991001000020", cost: 3200, sell: 5000, stock: 36 },
    { name: "Kopi Sachet 20g", sku: "MNM-003", barcode: "8991001000037", cost: 1200, sell: 2000, stock: 100 },
    { name: "Susu UHT Coklat 250ml", sku: "MNM-004", barcode: "8991001000044", cost: 4500, sell: 6500, stock: 24 },
  ],
  Makanan: [
    { name: "Mie Instan Goreng", sku: "MKN-001", barcode: "8992002000016", cost: 2600, sell: 3500, stock: 60 },
    { name: "Biskuit Coklat 120g", sku: "MKN-002", barcode: "8992002000023", cost: 5000, sell: 7500, stock: 30 },
    { name: "Roti Tawar", sku: "MKN-003", barcode: "8992002000030", cost: 11000, sell: 15000, stock: 12 },
    { name: "Snack Kentang 68g", sku: "MKN-004", barcode: "8992002000047", cost: 6500, sell: 9000, stock: 28 },
  ],
  "Alat Tulis": [
    { name: "Pulpen Hitam", sku: "ATK-001", barcode: "8993003000019", cost: 1500, sell: 3000, stock: 80 },
    { name: "Buku Tulis 38 lembar", sku: "ATK-002", barcode: "8993003000026", cost: 2800, sell: 4500, stock: 50 },
    { name: "Penghapus", sku: "ATK-003", barcode: "8993003000033", cost: 1000, sell: 2000, stock: 40 },
  ],
  "Kebutuhan Rumah": [
    { name: "Sabun Mandi Batang", sku: "RMH-001", barcode: "8994004000012", cost: 2800, sell: 4000, stock: 45 },
    { name: "Pasta Gigi 75g", sku: "RMH-002", barcode: "8994004000029", cost: 7000, sell: 10000, stock: 30 },
    { name: "Sampo Sachet", sku: "RMH-003", barcode: "8994004000036", cost: 700, sell: 1500, stock: 120 },
    { name: "Tisu Wajah 250s", sku: "RMH-004", barcode: "8994004000043", cost: 9000, sell: 13000, stock: 18 },
  ],
};

async function main() {
  // 1) Bersihkan (urutan dari anak → induk).
  await prisma.payment.deleteMany();
  await prisma.saleItem.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.stockMovement.deleteMany();
  await prisma.barcode.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
  await prisma.user.deleteMany();
  await prisma.setting.deleteMany();

  // 2) Pengguna. PIN demo: owner=1234, kasir=0000 (ganti di produksi!).
  const owner = await prisma.user.create({
    data: { name: "Pemilik Toko", username: "owner", pinHash: hashPin("1234"), role: "OWNER" },
  });
  await prisma.user.create({
    data: { name: "Kasir 1", username: "kasir", pinHash: hashPin("0000"), role: "CASHIER" },
  });

  // 3) Pengaturan toko. (Setting "printer" sengaja belum diisi — tambahkan lewat
  //    halaman Pengaturan nanti, mis: {"host":"192.168.1.50","port":9100,"openDrawer":true,"type":"EPSON"})
  await prisma.setting.create({
    data: {
      key: "store",
      value: JSON.stringify({
        name: "Toko Serba Ada",
        address: "Jl. Merdeka No. 10, Jakarta",
        phone: "0812-3456-7890",
      }),
    },
  });

  // 4) Kategori + produk + barcode + stok awal (ledger OPNAME).
  let productCount = 0;
  for (const [categoryName, items] of Object.entries(CATALOG)) {
    const category = await prisma.category.create({ data: { name: categoryName } });

    for (const p of items) {
      const product = await prisma.product.create({
        data: {
          name: p.name,
          sku: p.sku,
          categoryId: category.id,
          unit: p.unit ?? "pcs",
          costPrice: p.cost,
          sellPrice: p.sell,
          taxRate: p.taxRate ?? 0,
          barcodes: { create: [{ code: p.barcode }] },
        },
      });

      if (p.stock > 0) {
        await prisma.stockMovement.create({
          data: {
            productId: product.id,
            type: "OPNAME",
            qty: p.stock,
            ref: "SEED-STOK-AWAL",
            userId: owner.id,
          },
        });
      }
      productCount++;
    }
  }

  console.log(
    `Seed selesai: ${productCount} produk di ${Object.keys(CATALOG).length} kategori, 2 pengguna, 1 setting toko.`,
  );
  console.log("Login demo → owner / PIN 1234  |  kasir / PIN 0000");
}

main()
  .catch((e) => {
    console.error("Seed GAGAL:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
