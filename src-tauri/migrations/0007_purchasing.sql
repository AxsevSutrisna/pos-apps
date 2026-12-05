-- P2: pembelian (goods receipt) + supplier. Penerimaan barang menambah stok
-- (StockMovement type 'PURCHASE', satuan dasar) dan memperbarui HPP varian dengan
-- rata-rata bergerak (moving average) — perhitungan di TypeScript, tulis atomik
-- lewat command Rust create_purchase_tx. Purchase.total = pengeluaran riil.

CREATE TABLE IF NOT EXISTS Supplier (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  phone     TEXT,
  address   TEXT,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Purchase (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  supplierId  TEXT REFERENCES Supplier(id),
  warehouseId TEXT REFERENCES Warehouse(id),
  at          TEXT NOT NULL DEFAULT (datetime('now')),
  status      TEXT NOT NULL DEFAULT 'COMPLETED',
  total       INTEGER NOT NULL DEFAULT 0,
  note        TEXT,
  userId      TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_purchase_at ON Purchase(at);

CREATE TABLE IF NOT EXISTS PurchaseItem (
  id           TEXT PRIMARY KEY,
  purchaseId   TEXT NOT NULL REFERENCES Purchase(id) ON DELETE CASCADE,
  productId    TEXT NOT NULL REFERENCES Product(id),
  variantId    TEXT NOT NULL REFERENCES ProductVariant(id),
  name         TEXT NOT NULL,
  qty          INTEGER NOT NULL,            -- dalam satuan beli
  unitName     TEXT NOT NULL,
  unitFactor   INTEGER NOT NULL DEFAULT 1,  -- satuan dasar per 1 satuan beli
  unitCost     INTEGER NOT NULL,            -- harga beli per satuan beli
  lineTotal    INTEGER NOT NULL,
  avgCostAfter INTEGER NOT NULL DEFAULT 0   -- snapshot HPP rata-rata (per satuan dasar) setelah terima
);
CREATE INDEX IF NOT EXISTS idx_purchaseitem_purchase ON PurchaseItem(purchaseId);
