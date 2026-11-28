import { isTauri } from "@/data/repo";
import type { PrinterConfig } from "@/domain/types";
import { encodeEscPos, type ReceiptData } from "@/domain/receipt";

/**
 * Cetak struk ke printer thermal. Frontend menyusun byte ESC/POS, lalu command
 * Rust `print_receipt` yang mengirimnya via TCP. Hanya berfungsi di aplikasi
 * desktop (Tauri); di browser akan melempar pesan yang jelas.
 */
export async function printReceipt(
  data: ReceiptData,
  printer: PrinterConfig | null,
): Promise<void> {
  if (!printer || !printer.host.trim()) {
    throw new Error("Printer belum dikonfigurasi (Pengaturan → Printer).");
  }
  if (!isTauri()) {
    throw new Error("Cetak hanya tersedia di aplikasi desktop.");
  }
  const bytes = encodeEscPos(data, printer.openDrawer);
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("print_receipt", {
    host: printer.host.trim(),
    port: printer.port || 9100,
    data: Array.from(bytes),
  });
}
