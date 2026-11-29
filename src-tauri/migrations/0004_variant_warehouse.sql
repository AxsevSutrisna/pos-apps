-- P1 fondasi (tahap EKSPANSI, aditif): unit yang dijual/berstok = VARIAN.
-- Setiap Product punya >=1 varian; produk "tanpa varian" tetap punya 1 varian
-- default. SaleItem & StockMovement mulai mereferensi variantId; StockMovement
-- juga warehouseId. Pembacaan stok/laporan BELUM berubah (masih per-produk;
-- setara karena 1 varian default/produk) — kolom lama Product tetap ada.

-- 1) Varian produk (SKU jual/stok).
CREATE TABLE IF NOT EXISTS ProductVariant (
  id        TEXT PRIMARY KEY,
  productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
  name      TEXT NOT NULL DEFAULT 'Default',
  sku       TEXT UNIQUE,
  costPrice INTEGER NOT NULL DEFAULT 0,
  sellPrice INTEGER NOT NULL DEFAULT 0,
  taxRate   REAL NOT NULL DEFAULT 0,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variant_product ON ProductVariant(productId);

-- 2) Gudang/lokasi stok.
CREATE TABLE IF NOT EXISTS Warehouse (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  isDefault INTEGER NOT NULL DEFAULT 0,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Gudang default tetap (id stabil dipakai sbagai fallback di kode).
INSERT INTO Warehouse (id, name, isDefault, isActive, createdAt)
SELECT 'wh-default', 'Gudang Utama', 1, 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM Warehouse);

-- 3) Satu varian default per produk (id deterministik 'var-'||productId hanya
--    untuk backfill; produk baru memakai id acak & di-resolve lewat productId).
INSERT INTO ProductVariant (id, productId, name, sku, costPrice, sellPrice, taxRate, isActive, createdAt)
SELECT 'var-' || p.id, p.id, 'Default', p.sku, p.costPrice, p.sellPrice, p.taxRate, p.isActive, datetime('now')
FROM Product p
WHERE NOT EXISTS (SELECT 1 FROM ProductVariant v WHERE v.productId = p.id);

-- 4) Kolom referensi pada ledger & penjualan (nullable → backfill).
ALTER TABLE SaleItem ADD COLUMN variantId TEXT REFERENCES ProductVariant(id);
ALTER TABLE StockMovement ADD COLUMN variantId TEXT REFERENCES ProductVariant(id);
ALTER TABLE StockMovement ADD COLUMN warehouseId TEXT REFERENCES Warehouse(id);

UPDATE SaleItem
SET variantId = (SELECT v.id FROM ProductVariant v WHERE v.productId = SaleItem.productId LIMIT 1)
WHERE variantId IS NULL;

UPDATE StockMovement
SET variantId = (SELECT v.id FROM ProductVariant v WHERE v.productId = StockMovement.productId LIMIT 1)
WHERE variantId IS NULL;

UPDATE StockMovement SET warehouseId = 'wh-default' WHERE warehouseId IS NULL;

CREATE INDEX IF NOT EXISTS idx_movement_variant ON StockMovement(variantId);
CREATE INDEX IF NOT EXISTS idx_saleitem_variant ON SaleItem(variantId);
