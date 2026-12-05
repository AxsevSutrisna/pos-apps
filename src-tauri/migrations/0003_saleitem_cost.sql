-- P0 (correctness): snapshot HPP per baris penjualan.
-- Kolom `cost` = harga beli (HPP) per unit SAAT transaksi, agar laba historis
-- tidak bergeser ketika costPrice produk diubah kemudian.
ALTER TABLE SaleItem ADD COLUMN cost INTEGER NOT NULL DEFAULT 0;

-- Backfill baris lama dengan HPP produk saat ini. Perilaku laporan sebelumnya
-- memang memakai costPrice terkini, jadi ini menjaga angka historis tetap sama
-- untuk transaksi yang sudah ada; transaksi baru akan menyimpan HPP sebenarnya.
UPDATE SaleItem SET cost = COALESCE(
  (SELECT p.costPrice FROM Product p WHERE p.id = SaleItem.productId), 0
);
