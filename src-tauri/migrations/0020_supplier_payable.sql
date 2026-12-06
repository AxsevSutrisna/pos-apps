-- Tier 1: hutang supplier (accounts payable). Cermin dari Receivable (kasbon),
-- tapi sisi pembelian: bagian pembelian kredit/tempo yang belum dibayar.
-- Dibuat atomik bersama Purchase lewat command Rust create_purchase_tx.

CREATE TABLE IF NOT EXISTS Payable (
  id         TEXT PRIMARY KEY,
  supplierId TEXT REFERENCES Supplier(id),
  purchaseId TEXT REFERENCES Purchase(id),
  amount     INTEGER NOT NULL,                  -- pokok hutang (bagian kredit)
  paidAmount INTEGER NOT NULL DEFAULT 0,        -- total cicilan terbayar
  status     TEXT NOT NULL DEFAULT 'OPEN',      -- OPEN | PAID
  dueDate    TEXT,                              -- YYYY-MM-DD opsional (jatuh tempo)
  createdAt  TEXT NOT NULL,
  note       TEXT
);
CREATE INDEX IF NOT EXISTS idx_payable_supplier ON Payable(supplierId);
CREATE INDEX IF NOT EXISTS idx_payable_status ON Payable(status);

-- Pembayaran cicilan hutang ke supplier.
CREATE TABLE IF NOT EXISTS PayablePayment (
  id        TEXT PRIMARY KEY,
  payableId TEXT NOT NULL REFERENCES Payable(id),
  at        TEXT NOT NULL,
  amount    INTEGER NOT NULL,
  method    TEXT NOT NULL,                       -- CASH | QRIS | CARD
  userId    TEXT REFERENCES User(id),
  note      TEXT
);
CREATE INDEX IF NOT EXISTS idx_payablepayment_payable ON PayablePayment(payableId);
