-- Tier 1: mesin promo (Sprint 4b). Promo tingkat-nota: diskon otomatis & voucher,
-- dengan jadwal (tanggal, hari, jam/happy hour) dan syarat minimal belanja.
-- Evaluasi dilakukan di TypeScript (domain/promo.ts); tabel ini hanya menyimpan aturan.

CREATE TABLE IF NOT EXISTS Promo (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,                 -- ORDER_PERCENT | ORDER_AMOUNT
  value       INTEGER NOT NULL,              -- persen (1..100) atau Rupiah
  minSpend    INTEGER NOT NULL DEFAULT 0,
  maxDiscount INTEGER NOT NULL DEFAULT 0,    -- cap potongan (persen); 0 = tanpa cap
  code        TEXT,                          -- null = otomatis; terisi = voucher
  startDate   TEXT,                          -- YYYY-MM-DD
  endDate     TEXT,
  daysOfWeek  TEXT,                          -- CSV 0..6 (Minggu..Sabtu); kosong = semua
  startTime   TEXT,                          -- HH:MM
  endTime     TEXT,
  priority    INTEGER NOT NULL DEFAULT 0,
  isActive    INTEGER NOT NULL DEFAULT 1,
  createdAt   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promo_active ON Promo(isActive);
CREATE INDEX IF NOT EXISTS idx_promo_code ON Promo(code);
