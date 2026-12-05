-- P1/P2: sesi stok opname (hitung fisik). Saat diposting, tiap baris berselisih
-- menghasilkan StockMovement type 'OPNAME' sebesar selisih (counted - system),
-- sehingga stok menjadi nilai hasil hitung. Sesi disimpan untuk audit.

CREATE TABLE IF NOT EXISTS StockOpname (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  warehouseId TEXT REFERENCES Warehouse(id),
  at          TEXT NOT NULL DEFAULT (datetime('now')),
  status      TEXT NOT NULL DEFAULT 'POSTED', -- POSTED (MVP; DRAFT menyusul)
  note        TEXT,
  userId      TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_opname_at ON StockOpname(at);

CREATE TABLE IF NOT EXISTS StockOpnameItem (
  id         TEXT PRIMARY KEY,
  opnameId   TEXT NOT NULL REFERENCES StockOpname(id) ON DELETE CASCADE,
  productId  TEXT NOT NULL REFERENCES Product(id),
  variantId  TEXT NOT NULL REFERENCES ProductVariant(id),
  name       TEXT NOT NULL,
  unitName   TEXT NOT NULL,          -- satuan dasar (hitung dalam satuan dasar)
  systemQty  INTEGER NOT NULL,       -- stok sistem saat posting
  countedQty INTEGER NOT NULL,       -- hasil hitung fisik
  diff       INTEGER NOT NULL        -- countedQty - systemQty
);
CREATE INDEX IF NOT EXISTS idx_opnameitem_opname ON StockOpnameItem(opnameId);
