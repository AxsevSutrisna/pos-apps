-- P2b: tingkat harga (grup pelanggan) + daftar harga per (varian, grup, satuan).
-- Harga jual efektif = override bila ada, kalau tidak hargaDasar × faktor satuan.

CREATE TABLE IF NOT EXISTS CustomerGroup (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  isDefault INTEGER NOT NULL DEFAULT 0,
  isActive  INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Grup default "Umum" (eceran). Id stabil dipakai sebagai fallback di kode.
INSERT INTO CustomerGroup (id, name, isDefault, isActive, createdAt)
SELECT 'grp-umum', 'Umum', 1, 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM CustomerGroup);

CREATE TABLE IF NOT EXISTS VariantPrice (
  id        TEXT PRIMARY KEY,
  variantId TEXT NOT NULL REFERENCES ProductVariant(id) ON DELETE CASCADE,
  groupId   TEXT NOT NULL REFERENCES CustomerGroup(id) ON DELETE CASCADE,
  unitName  TEXT NOT NULL,
  price     INTEGER NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (variantId, groupId, unitName)
);
CREATE INDEX IF NOT EXISTS idx_variantprice_variant ON VariantPrice(variantId);
