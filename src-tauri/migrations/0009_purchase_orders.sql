-- P2: Purchase Order (pesanan pembelian) — pesan dulu, terima kemudian. PO tidak
-- berdampak ke stok; saat diterima, dibuatkan Purchase (goods receipt) dan PO
-- ditandai RECEIVED (atomik via create_purchase_tx dengan poId).

CREATE TABLE IF NOT EXISTS PurchaseOrder (
  id         TEXT PRIMARY KEY,
  number     TEXT NOT NULL UNIQUE,
  supplierId TEXT REFERENCES Supplier(id),
  at         TEXT NOT NULL DEFAULT (datetime('now')),
  status     TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | RECEIVED | CANCELLED
  total      INTEGER NOT NULL DEFAULT 0,   -- estimasi
  note       TEXT,
  userId     TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_po_at ON PurchaseOrder(at);

CREATE TABLE IF NOT EXISTS PurchaseOrderItem (
  id         TEXT PRIMARY KEY,
  poId       TEXT NOT NULL REFERENCES PurchaseOrder(id) ON DELETE CASCADE,
  productId  TEXT NOT NULL REFERENCES Product(id),
  variantId  TEXT NOT NULL REFERENCES ProductVariant(id),
  name       TEXT NOT NULL,
  qty        INTEGER NOT NULL,
  unitName   TEXT NOT NULL,
  unitFactor INTEGER NOT NULL DEFAULT 1,
  unitCost   INTEGER NOT NULL,
  lineTotal  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_poitem_po ON PurchaseOrderItem(poId);

-- Tautan penerimaan ke PO asalnya (bila penerimaan berasal dari sebuah PO).
ALTER TABLE Purchase ADD COLUMN poId TEXT REFERENCES PurchaseOrder(id);
