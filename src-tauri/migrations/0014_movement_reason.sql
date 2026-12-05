-- P2: alasan pergerakan stok (terutama penyesuaian manual → pelacakan susut).
-- Kolom nullable: hanya penyesuaian (ADJUSTMENT) yang mengisinya; pergerakan
-- lain (SALE/PURCHASE/OPNAME/TRANSFER/RETURN) tetap NULL.
ALTER TABLE StockMovement ADD COLUMN reason TEXT;
