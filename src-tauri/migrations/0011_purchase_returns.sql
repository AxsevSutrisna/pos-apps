-- P2: retur pembelian (barang keluar ke supplier). Mengurangi stok
-- (StockMovement type 'RETURN', satuan dasar) dan mengoreksi HPP rata-rata.
-- Rata-rata bergerak arus-keluar: nilai sisa = stok×HPP − qty×biayaRetur;
-- bila biayaRetur = HPP maka HPP tak berubah (default). Atomik via Rust.

CREATE TABLE IF NOT EXISTS PurchaseReturn (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  supplierId  TEXT REFERENCES Supplier(id),
  warehouseId TEXT REFERENCES Warehouse(id),
  at          TEXT NOT NULL DEFAULT (datetime('now')),
  status      TEXT NOT NULL DEFAULT 'COMPLETED',
  total       INTEGER NOT NULL DEFAULT 0, -- nilai retur (Rupiah)
  note        TEXT,
  userId      TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_preturn_at ON PurchaseReturn(at);

CREATE TABLE IF NOT EXISTS PurchaseReturnItem (
  id           TEXT PRIMARY KEY,
  returnId     TEXT NOT NULL REFERENCES PurchaseReturn(id) ON DELETE CASCADE,
  productId    TEXT NOT NULL REFERENCES Product(id),
  variantId    TEXT NOT NULL REFERENCES ProductVariant(id),
  name         TEXT NOT NULL,
  qty          INTEGER NOT NULL,            -- dalam satuan retur
  unitName     TEXT NOT NULL,
  unitFactor   INTEGER NOT NULL DEFAULT 1,
  unitCost     INTEGER NOT NULL,            -- biaya retur per satuan
  lineTotal    INTEGER NOT NULL,
  avgCostAfter INTEGER NOT NULL DEFAULT 0   -- HPP rata-rata (per satuan dasar) setelah retur
);
CREATE INDEX IF NOT EXISTS idx_preturnitem_return ON PurchaseReturnItem(returnId);
