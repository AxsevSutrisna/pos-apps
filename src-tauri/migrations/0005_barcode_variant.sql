-- P1b (tahap ekspansi, aditif): barcode milik VARIAN (varian berbeda dapat
-- punya barcode berbeda). Tambah variantId (nullable) + backfill ke varian
-- default produk. Kolom productId dipertahankan agar aditif & tak merusak
-- pembacaan lama (findProductByCode masih lewat Barcode→Product).
ALTER TABLE Barcode ADD COLUMN variantId TEXT REFERENCES ProductVariant(id);

UPDATE Barcode
SET variantId = (
  SELECT v.id FROM ProductVariant v
  WHERE v.productId = Barcode.productId
  ORDER BY v.createdAt LIMIT 1
)
WHERE variantId IS NULL;

CREATE INDEX IF NOT EXISTS idx_barcode_variant ON Barcode(variantId);
