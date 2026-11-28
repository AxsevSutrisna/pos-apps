-- Skema awal POS (SQLite). Terjemahan dari legacy/prisma/schema.prisma.
-- Uang = INTEGER Rupiah. Tanggal = TEXT ISO. Boolean = INTEGER (0/1).
-- Urutan tabel menghormati referensi FK (tabel acuan dibuat lebih dulu).

CREATE TABLE IF NOT EXISTS Category (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS User (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  username  TEXT NOT NULL UNIQUE,
  pinHash   TEXT NOT NULL,
  role      TEXT NOT NULL DEFAULT 'CASHIER', -- OWNER | ADMIN | CASHIER
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Product (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  sku        TEXT UNIQUE,
  categoryId TEXT REFERENCES Category(id),
  unit       TEXT NOT NULL DEFAULT 'pcs',
  costPrice  INTEGER NOT NULL DEFAULT 0,
  sellPrice  INTEGER NOT NULL DEFAULT 0,
  taxRate    REAL NOT NULL DEFAULT 0,
  isActive   INTEGER NOT NULL DEFAULT 1,
  createdAt  TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_product_name ON Product(name);

CREATE TABLE IF NOT EXISTS Barcode (
  id        TEXT PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,
  productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_barcode_product ON Barcode(productId);

CREATE TABLE IF NOT EXISTS StockMovement (
  id        TEXT PRIMARY KEY,
  productId TEXT NOT NULL REFERENCES Product(id),
  type      TEXT NOT NULL, -- SALE | PURCHASE | ADJUSTMENT | RETURN | OPNAME
  qty       INTEGER NOT NULL,
  ref       TEXT,
  at        TEXT NOT NULL DEFAULT (datetime('now')),
  userId    TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_movement_product ON StockMovement(productId);
CREATE INDEX IF NOT EXISTS idx_movement_at ON StockMovement(at);

CREATE TABLE IF NOT EXISTS Sale (
  id        TEXT PRIMARY KEY,
  number    TEXT NOT NULL UNIQUE,
  at        TEXT NOT NULL DEFAULT (datetime('now')),
  cashierId TEXT REFERENCES User(id),
  status    TEXT NOT NULL DEFAULT 'COMPLETED', -- COMPLETED | HELD | VOID | RETURNED
  subtotal  INTEGER NOT NULL DEFAULT 0,
  discount  INTEGER NOT NULL DEFAULT 0,
  tax       INTEGER NOT NULL DEFAULT 0,
  total     INTEGER NOT NULL DEFAULT 0,
  paid      INTEGER NOT NULL DEFAULT 0,
  change    INTEGER NOT NULL DEFAULT 0,
  note      TEXT
);
CREATE INDEX IF NOT EXISTS idx_sale_at ON Sale(at);
CREATE INDEX IF NOT EXISTS idx_sale_status ON Sale(status);

CREATE TABLE IF NOT EXISTS SaleItem (
  id        TEXT PRIMARY KEY,
  saleId    TEXT NOT NULL REFERENCES Sale(id) ON DELETE CASCADE,
  productId TEXT NOT NULL REFERENCES Product(id),
  name      TEXT NOT NULL,
  qty       INTEGER NOT NULL,
  price     INTEGER NOT NULL,
  discount  INTEGER NOT NULL DEFAULT 0,
  lineTotal INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saleitem_sale ON SaleItem(saleId);

CREATE TABLE IF NOT EXISTS Payment (
  id     TEXT PRIMARY KEY,
  saleId TEXT NOT NULL REFERENCES Sale(id) ON DELETE CASCADE,
  method TEXT NOT NULL, -- CASH | QRIS | CARD
  amount INTEGER NOT NULL,
  at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payment_sale ON Payment(saleId);

CREATE TABLE IF NOT EXISTS Setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
