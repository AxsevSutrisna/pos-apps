-- Tier 1: jejak audit (audit log) untuk aksi sensitif — void, retur, kas, piutang,
-- hutang, pengeluaran, backup/restore. Dicatat best-effort dari layer aplikasi
-- (aktor = pengguna yang sedang login). Tujuan: pencegahan kecurangan & telusur.

CREATE TABLE IF NOT EXISTS AuditLog (
  id         TEXT PRIMARY KEY,
  at         TEXT NOT NULL,
  userId     TEXT REFERENCES User(id),
  userName   TEXT,          -- snapshot nama aktor (tetap ada walau user dihapus)
  action     TEXT NOT NULL, -- VOID_SALE | RETURN_SALE | CASH_IN | ... (lihat domain/audit.ts)
  detail     TEXT,          -- ringkasan manusiawi
  refType    TEXT,          -- SALE | SHIFT | RECEIVABLE | PAYABLE | EXPENSE | DB
  refId      TEXT,
  approvedBy TEXT           -- nama manajer penyetuju (bila lewat override PIN)
);
CREATE INDEX IF NOT EXISTS idx_auditlog_at ON AuditLog(at);
CREATE INDEX IF NOT EXISTS idx_auditlog_action ON AuditLog(action);
