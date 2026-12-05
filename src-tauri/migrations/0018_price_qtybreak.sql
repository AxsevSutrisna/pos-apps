-- Sprint 4: harga grosir per kuantitas (qty-break).
-- VariantPrice lama hanya 1 harga per (varian, grup, satuan). Tambah kolom minQty
-- agar bisa beberapa tingkat (mis. >=1 harga eceran, >=12 harga grosir). UNIQUE
-- lama tak memuat minQty, jadi tabel dibuat ulang (cara standar SQLite).

ALTER TABLE VariantPrice RENAME TO VariantPrice_old;

CREATE TABLE VariantPrice (
  id        TEXT PRIMARY KEY,
  variantId TEXT NOT NULL REFERENCES ProductVariant(id) ON DELETE CASCADE,
  groupId   TEXT NOT NULL REFERENCES CustomerGroup(id) ON DELETE CASCADE,
  unitName  TEXT NOT NULL,
  minQty    INTEGER NOT NULL DEFAULT 1,     -- berlaku bila qty beli >= minQty
  price     INTEGER NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (variantId, groupId, unitName, minQty)
);

INSERT INTO VariantPrice (id, variantId, groupId, unitName, minQty, price, createdAt)
  SELECT id, variantId, groupId, unitName, 1, price, createdAt FROM VariantPrice_old;

DROP TABLE VariantPrice_old;
CREATE INDEX IF NOT EXISTS idx_variantprice_variant ON VariantPrice(variantId);
