-- P3: transfer stok antar gudang. Tidak mengubah stok global maupun HPP —
-- memindahkan saldo dari gudang asal ke gudang tujuan. Tiap baris menghasilkan
-- DUA StockMovement type 'TRANSFER': keluar (−) di gudang asal, masuk (+) di
-- gudang tujuan. Atomik via Rust create_transfer_tx.

CREATE TABLE IF NOT EXISTS StockTransfer (
  id              TEXT PRIMARY KEY,
  number          TEXT NOT NULL UNIQUE,
  fromWarehouseId TEXT NOT NULL REFERENCES Warehouse(id),
  toWarehouseId   TEXT NOT NULL REFERENCES Warehouse(id),
  at              TEXT NOT NULL DEFAULT (datetime('now')),
  status          TEXT NOT NULL DEFAULT 'COMPLETED',
  note            TEXT,
  userId          TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_transfer_at ON StockTransfer(at);

CREATE TABLE IF NOT EXISTS StockTransferItem (
  id         TEXT PRIMARY KEY,
  transferId TEXT NOT NULL REFERENCES StockTransfer(id) ON DELETE CASCADE,
  productId  TEXT NOT NULL REFERENCES Product(id),
  variantId  TEXT NOT NULL REFERENCES ProductVariant(id),
  name       TEXT NOT NULL,
  qty        INTEGER NOT NULL,           -- dalam satuan pindah
  unitName   TEXT NOT NULL,
  unitFactor INTEGER NOT NULL DEFAULT 1,
  baseQty    INTEGER NOT NULL            -- qty × unitFactor (satuan dasar)
);
CREATE INDEX IF NOT EXISTS idx_transferitem_transfer ON StockTransferItem(transferId);
