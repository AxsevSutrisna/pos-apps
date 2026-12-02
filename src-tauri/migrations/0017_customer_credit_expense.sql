-- Sprint 3: pelanggan (CRM), kasbon/piutang, dan pengeluaran operasional.

-- Pelanggan (entitas CRM; berbeda dari CustomerGroup yang hanya tingkat harga).
CREATE TABLE IF NOT EXISTS Customer (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  phone     TEXT,
  address   TEXT,
  note      TEXT,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_name ON Customer(name);

-- Tautan penjualan -> pelanggan (null = pembeli umum).
ALTER TABLE Sale ADD COLUMN customerId TEXT REFERENCES Customer(id);

-- Piutang (kasbon): bagian penjualan yang belum dibayar, per transaksi kredit.
CREATE TABLE IF NOT EXISTS Receivable (
  id         TEXT PRIMARY KEY,
  customerId TEXT NOT NULL REFERENCES Customer(id),
  saleId     TEXT REFERENCES Sale(id),
  amount     INTEGER NOT NULL,                  -- pokok piutang (bagian kredit)
  paidAmount INTEGER NOT NULL DEFAULT 0,        -- total cicilan terbayar
  status     TEXT NOT NULL DEFAULT 'OPEN',      -- OPEN | PAID
  createdAt  TEXT NOT NULL,
  note       TEXT
);
CREATE INDEX IF NOT EXISTS idx_receivable_customer ON Receivable(customerId);
CREATE INDEX IF NOT EXISTS idx_receivable_status ON Receivable(status);

-- Pembayaran cicilan piutang.
CREATE TABLE IF NOT EXISTS ReceivablePayment (
  id           TEXT PRIMARY KEY,
  receivableId TEXT NOT NULL REFERENCES Receivable(id),
  at           TEXT NOT NULL,
  amount       INTEGER NOT NULL,
  method       TEXT NOT NULL,                   -- CASH | QRIS | CARD
  userId       TEXT REFERENCES User(id),
  note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_rcvpayment_receivable ON ReceivablePayment(receivableId);

-- Pengeluaran operasional (untuk laba bersih). Beda dari CashMovement (laci kas).
CREATE TABLE IF NOT EXISTS Expense (
  id       TEXT PRIMARY KEY,
  at       TEXT NOT NULL,
  category TEXT,
  amount   INTEGER NOT NULL,
  note     TEXT,
  userId   TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_expense_at ON Expense(at);
