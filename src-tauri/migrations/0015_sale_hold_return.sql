-- Sprint 1: tahan transaksi (HeldSale) + tautan nota retur ke nota asal.

-- Keranjang yang ditahan (belum dibayar; stok BELUM dikurangi). Data keranjang
-- disimpan sebagai JSON agar fleksibel (baris, tingkat harga, catatan).
CREATE TABLE IF NOT EXISTS HeldSale (
  id         TEXT PRIMARY KEY,
  label      TEXT,                                   -- nama pelanggan/meja (opsional)
  at         TEXT NOT NULL DEFAULT (datetime('now')),
  cashierId  TEXT REFERENCES User(id),
  itemCount  INTEGER NOT NULL DEFAULT 0,
  total      INTEGER NOT NULL DEFAULT 0,
  data       TEXT NOT NULL                           -- JSON: { lines, groupId, note }
);
CREATE INDEX IF NOT EXISTS idx_heldsale_at ON HeldSale(at);

-- Tautan nota retur -> nota asal. Null untuk penjualan biasa & void.
-- (SQLite mengizinkan ADD COLUMN dengan REFERENCES selama default-nya NULL.)
ALTER TABLE Sale ADD COLUMN refSaleId TEXT REFERENCES Sale(id);
