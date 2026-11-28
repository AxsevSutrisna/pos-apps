import "server-only";
// Cetak struk ke printer thermal jaringan (ESC/POS over TCP, biasanya port 9100).
// Dependensi: `npm i node-thermal-printer`. Import dibuat DINAMIS agar project tetap
// bisa dibuild sebelum dependensi/printer tersedia (stub skeleton).

export interface ReceiptLine {
  name: string;
  qty: number;
  price: number; // Rupiah per unit
  lineTotal: number; // Rupiah
}

export interface ReceiptData {
  store: { name: string; address?: string; phone?: string };
  number: string;
  at: Date;
  cashier?: string;
  items: ReceiptLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payments: { method: string; amount: number }[];
  paid: number;
  change: number;
  footer?: string;
}

export interface PrinterConfig {
  host: string; // IP printer, mis. "192.168.1.50"
  port?: number; // default 9100
  openDrawer?: boolean; // buka laci kas setelah cetak
  type?: "EPSON" | "STAR";
}

function rp(n: number): string {
  return new Intl.NumberFormat("id-ID").format(n ?? 0);
}

/**
 * Bangun & kirim struk ke printer. Lempar error bila gagal konek
 * agar pemanggil bisa menampilkan pesan ke kasir (cetak boleh diulang).
 */
export async function printReceipt(
  data: ReceiptData,
  cfg: PrinterConfig,
): Promise<void> {
  const { ThermalPrinter, PrinterTypes } = await import("node-thermal-printer");

  const printer = new ThermalPrinter({
    type: cfg.type === "STAR" ? PrinterTypes.STAR : PrinterTypes.EPSON,
    interface: `tcp://${cfg.host}:${cfg.port ?? 9100}`,
    removeSpecialCharacters: false,
    options: { timeout: 4000 },
  });

  const ok = await printer.isPrinterConnected();
  if (!ok) throw new Error(`Printer tidak terhubung di ${cfg.host}:${cfg.port ?? 9100}`);

  printer.alignCenter();
  printer.bold(true);
  printer.println(data.store.name);
  printer.bold(false);
  if (data.store.address) printer.println(data.store.address);
  if (data.store.phone) printer.println(data.store.phone);
  printer.drawLine();

  printer.alignLeft();
  printer.println(`No   : ${data.number}`);
  printer.println(`Waktu: ${data.at.toLocaleString("id-ID")}`);
  if (data.cashier) printer.println(`Kasir: ${data.cashier}`);
  printer.drawLine();

  for (const it of data.items) {
    printer.println(it.name);
    printer.leftRight(`  ${it.qty} x ${rp(it.price)}`, rp(it.lineTotal));
  }
  printer.drawLine();

  printer.leftRight("Subtotal", rp(data.subtotal));
  if (data.discount > 0) printer.leftRight("Diskon", `-${rp(data.discount)}`);
  if (data.tax > 0) printer.leftRight("Pajak", rp(data.tax));
  printer.bold(true);
  printer.leftRight("TOTAL", rp(data.total));
  printer.bold(false);
  for (const p of data.payments) printer.leftRight(p.method, rp(p.amount));
  printer.leftRight("Kembali", rp(data.change));
  printer.drawLine();

  printer.alignCenter();
  printer.println(data.footer ?? "Terima kasih telah berbelanja");
  printer.cut();

  if (cfg.openDrawer) printer.openCashDrawer();

  await printer.execute();
}
