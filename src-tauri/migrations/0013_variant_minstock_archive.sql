-- P0: disiplin stok & CRUD aman.
-- 1) minStock per varian → ambang "stok menipis" yang dapat diatur
--    (menggantikan ambang keras ≤ 5 di UI). Default 5, backfill otomatis.
-- 2) isArchived per varian → soft-delete: varian disembunyikan dari katalog
--    tapi riwayat ledger/penjualan tetap utuh (integritas stok & akuntansi).
ALTER TABLE ProductVariant ADD COLUMN minStock INTEGER NOT NULL DEFAULT 5;
ALTER TABLE ProductVariant ADD COLUMN isArchived INTEGER NOT NULL DEFAULT 0;
