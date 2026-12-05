-- Sprint 4: pelacakan batch & kedaluwarsa (ringan).
-- Catatan batch yang diterima beserta tanggal kedaluwarsa, untuk laporan
-- "akan/sudah kedaluwarsa". Stok tetap dihitung per-varian (bukan per-batch),
-- jadi ini bersifat informatif — belum FEFO otomatis.
CREATE TABLE IF NOT EXISTS StockBatch (
  id         TEXT PRIMARY KEY,
  variantId  TEXT NOT NULL REFERENCES ProductVariant(id) ON DELETE CASCADE,
  batchNo    TEXT,
  expiryDate TEXT,                              -- YYYY-MM-DD (atau null)
  qty        INTEGER NOT NULL DEFAULT 0,        -- jumlah diterima (satuan dasar)
  note       TEXT,
  createdAt  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stockbatch_variant ON StockBatch(variantId);
CREATE INDEX IF NOT EXISTS idx_stockbatch_expiry ON StockBatch(expiryDate);
