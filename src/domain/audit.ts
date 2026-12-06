// Aksi yang dicatat di jejak audit (AuditLog). Key disimpan di DB; label dipakai UI.

export type AuditAction =
  | "VOID_SALE"
  | "RETURN_SALE"
  | "SHIFT_OPEN"
  | "SHIFT_CLOSE"
  | "CASH_IN"
  | "CASH_OUT"
  | "PAY_RECEIVABLE"
  | "PAY_SUPPLIER"
  | "EXPENSE_ADD"
  | "EXPENSE_DELETE"
  | "BACKUP"
  | "RESTORE";

export const AUDIT_LABEL: Record<AuditAction, string> = {
  VOID_SALE: "Void transaksi",
  RETURN_SALE: "Retur penjualan",
  SHIFT_OPEN: "Buka shift",
  SHIFT_CLOSE: "Tutup shift",
  CASH_IN: "Kas masuk",
  CASH_OUT: "Kas keluar",
  PAY_RECEIVABLE: "Pelunasan piutang",
  PAY_SUPPLIER: "Bayar hutang supplier",
  EXPENSE_ADD: "Tambah pengeluaran",
  EXPENSE_DELETE: "Hapus pengeluaran",
  BACKUP: "Cadangkan database",
  RESTORE: "Pulihkan database",
};

/** Label tahan-banting untuk action apa pun (termasuk yang belum terdaftar). */
export function auditLabel(action: string): string {
  return (AUDIT_LABEL as Record<string, string>)[action] ?? action;
}

/** Aksi yang tergolong sensitif (ditandai di UI). */
export const SENSITIVE_ACTIONS: AuditAction[] = ["VOID_SALE", "RETURN_SALE", "EXPENSE_DELETE"];
