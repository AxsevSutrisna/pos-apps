-- Tier 1 (lanjutan): BXGY (beli-X-gratis/diskon-Y) tingkat item untuk mesin promo.
-- Kolom tambahan pada Promo (kind baru: BUY_X_GET_Y). Aditif agar aman untuk DB
-- yang sudah menerapkan migrasi 0022.

ALTER TABLE Promo ADD COLUMN buyVariantId   TEXT;
ALTER TABLE Promo ADD COLUMN buyQty         INTEGER NOT NULL DEFAULT 0;
ALTER TABLE Promo ADD COLUMN getVariantId   TEXT;
ALTER TABLE Promo ADD COLUMN getQty         INTEGER NOT NULL DEFAULT 0;
ALTER TABLE Promo ADD COLUMN getDiscountPct INTEGER NOT NULL DEFAULT 0;
