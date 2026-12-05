-- P1: satuan transaksi + konversi. Stok tetap disimpan dalam SATUAN DASAR;
-- jual/beli boleh pakai satuan alternatif (factor = satuan dasar per 1 satuan).
CREATE TABLE IF NOT EXISTS ProductUnit (
  id        TEXT PRIMARY KEY,
  productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  factor    INTEGER NOT NULL DEFAULT 1, -- satuan dasar per 1 satuan ini
  isBase    INTEGER NOT NULL DEFAULT 0,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_productunit_product ON ProductUnit(productId);

-- Satuan dasar per produk dari Product.unit (id deterministik untuk backfill).
INSERT INTO ProductUnit (id, productId, name, factor, isBase, isActive, createdAt)
SELECT 'unit-' || p.id, p.id, p.unit, 1, 1, 1, datetime('now')
FROM Product p
WHERE NOT EXISTS (SELECT 1 FROM ProductUnit u WHERE u.productId = p.id);

-- SaleItem: snapshot satuan terjual (qty & harga pada SaleItem dalam satuan ini).
ALTER TABLE SaleItem ADD COLUMN unitName TEXT;
ALTER TABLE SaleItem ADD COLUMN unitFactor INTEGER NOT NULL DEFAULT 1;
UPDATE SaleItem
SET unitName = COALESCE(
  (SELECT p.unit FROM Product p WHERE p.id = SaleItem.productId), 'pcs'
)
WHERE unitName IS NULL;
