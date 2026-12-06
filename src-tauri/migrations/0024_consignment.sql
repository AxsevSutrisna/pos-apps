-- Tier 3: konsinyasi / titip jual. Barang milik consignor (dicatat sebagai Supplier)
-- dititipkan untuk dijual; toko hanya berutang atas unit yang TERJUAL, sisanya
-- dikembalikan. Penerimaan menambah stok + HPP (moving average) tapi TIDAK membuat
-- Purchase/hutang. Saat settlement (hitung fisik): sisa dikembalikan (stok keluar)
-- dan unit terjual menjadi Payable (hutang ke consignor). Semua atomik via Rust.

CREATE TABLE IF NOT EXISTS Consignment (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  supplierId  TEXT REFERENCES Supplier(id),
  warehouseId TEXT REFERENCES Warehouse(id),
  at          TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | SETTLED
  note        TEXT,
  userId      TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_consignment_supplier ON Consignment(supplierId);
CREATE INDEX IF NOT EXISTS idx_consignment_status ON Consignment(status);

CREATE TABLE IF NOT EXISTS ConsignmentItem (
  id            TEXT PRIMARY KEY,
  consignmentId TEXT NOT NULL REFERENCES Consignment(id) ON DELETE CASCADE,
  productId     TEXT NOT NULL REFERENCES Product(id),
  variantId     TEXT NOT NULL REFERENCES ProductVariant(id),
  name          TEXT NOT NULL,
  qty           INTEGER NOT NULL,          -- dititipkan (satuan dasar)
  unitPrice     INTEGER NOT NULL,          -- harga titip per unit (dibayar bila terjual)
  qtyReturned   INTEGER NOT NULL DEFAULT 0,
  qtySold       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_consignmentitem_consignment ON ConsignmentItem(consignmentId);
