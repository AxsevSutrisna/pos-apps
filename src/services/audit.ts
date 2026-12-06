import { getRepo } from "@/data/repo";
import type { AuditEntryInput } from "@/data/repo";

/**
 * Catat jejak audit secara best-effort: kegagalan pencatatan TIDAK boleh
 * menggagalkan aksi utama (void, retur, pembayaran, dll.) yang sudah berhasil.
 */
export async function recordAudit(entry: AuditEntryInput): Promise<void> {
  try {
    const repo = await getRepo();
    await repo.logAudit(entry);
  } catch {
    /* abaikan: audit bersifat best-effort */
  }
}
