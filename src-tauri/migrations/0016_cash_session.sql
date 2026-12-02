-- Sprint 2: manajemen shift kasir / buka-tutup kas + rekonsiliasi laci.

-- Satu sesi kas (shift). Hanya boleh ada satu berstatus OPEN pada satu waktu.
-- expectedCash di-snapshot saat tutup (seperti laporan Z) agar riwayat stabil.
CREATE TABLE IF NOT EXISTS CashSession (
  id           TEXT PRIMARY KEY,
  openedAt     TEXT NOT NULL,
  openedBy     TEXT REFERENCES User(id),
  openingFloat INTEGER NOT NULL DEFAULT 0,       -- kas awal (modal laci)
  closedAt     TEXT,
  closedBy     TEXT REFERENCES User(id),
  countedCash  INTEGER,                           -- uang fisik saat tutup
  expectedCash INTEGER,                           -- perkiraan laci saat tutup
  status       TEXT NOT NULL DEFAULT 'OPEN',      -- OPEN | CLOSED
  note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_cashsession_status ON CashSession(status);
CREATE INDEX IF NOT EXISTS idx_cashsession_openedAt ON CashSession(openedAt);

-- Kas masuk / keluar di luar penjualan (setor, ambil, beli galon, dsb).
CREATE TABLE IF NOT EXISTS CashMovement (
  id        TEXT PRIMARY KEY,
  sessionId TEXT NOT NULL REFERENCES CashSession(id),
  at        TEXT NOT NULL,
  type      TEXT NOT NULL,                         -- CASH_IN | CASH_OUT
  amount    INTEGER NOT NULL,                      -- selalu positif
  note      TEXT,
  userId    TEXT REFERENCES User(id)
);
CREATE INDEX IF NOT EXISTS idx_cashmovement_session ON CashMovement(sessionId);
