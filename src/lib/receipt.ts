// Pembuatan struk thermal. Dua keluaran dari data yang sama:
//   formatReceiptText() → teks polos untuk PRATINJAU di layar (dipakai sekarang)
//   encodeEscPos()      → byte ESC/POS untuk dikirim ke printer (dipakai lewat Tauri nanti)
// Tidak ada dependensi eksternal — pengganti `node-thermal-printer`.

export interface ReceiptLine {
  name: string;
  qty: number;
  price: number;
  lineTotal: number;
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

// Lebar kertas dalam karakter: 32 untuk 58mm, 48 untuk 80mm.
const WIDTH = 32;

function rp(n: number): string {
  return new Intl.NumberFormat("id-ID").format(n ?? 0);
}

function center(s: string): string {
  const pad = Math.max(0, Math.floor((WIDTH - s.length) / 2));
  return " ".repeat(pad) + s;
}

function leftRight(left: string, right: string): string {
  const space = Math.max(1, WIDTH - left.length - right.length);
  if (left.length + right.length >= WIDTH) {
    return (left + " " + right).slice(0, WIDTH);
  }
  return left + " ".repeat(space) + right;
}

const line = () => "-".repeat(WIDTH);

/** Susun struk sebagai teks polos (untuk pratinjau layar). */
export function formatReceiptText(d: ReceiptData): string {
  const rows: string[] = [];
  rows.push(center(d.store.name));
  if (d.store.address) rows.push(center(d.store.address));
  if (d.store.phone) rows.push(center(d.store.phone));
  rows.push(line());
  rows.push(`No   : ${d.number}`);
  rows.push(`Waktu: ${d.at.toLocaleString("id-ID")}`);
  if (d.cashier) rows.push(`Kasir: ${d.cashier}`);
  rows.push(line());
  for (const it of d.items) {
    rows.push(it.name);
    rows.push(leftRight(`  ${it.qty} x ${rp(it.price)}`, rp(it.lineTotal)));
  }
  rows.push(line());
  rows.push(leftRight("Subtotal", rp(d.subtotal)));
  if (d.discount > 0) rows.push(leftRight("Diskon", `-${rp(d.discount)}`));
  if (d.tax > 0) rows.push(leftRight("Pajak", rp(d.tax)));
  rows.push(leftRight("TOTAL", rp(d.total)));
  for (const p of d.payments) rows.push(leftRight(p.method, rp(p.amount)));
  rows.push(leftRight("Kembali", rp(d.change)));
  rows.push(line());
  rows.push(center(d.footer ?? "Terima kasih telah berbelanja"));
  return rows.join("\n");
}

// ---- ESC/POS (byte) — dipakai command printer Tauri di increment berikutnya ----

const ESC = 0x1b;
const GS = 0x1d;

/** Encode teks struk + perintah kontrol dasar jadi byte ESC/POS. */
export function encodeEscPos(d: ReceiptData, openDrawer = false): Uint8Array {
  const bytes: number[] = [];
  const push = (...b: number[]) => bytes.push(...b);
  const text = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff);
  };
  const feed = () => push(0x0a);

  push(ESC, 0x40); // ESC @  — inisialisasi
  text(formatReceiptText(d));
  feed();
  feed();
  feed();
  push(GS, 0x56, 0x00); // GS V 0 — potong kertas (full cut)
  if (openDrawer) push(ESC, 0x70, 0x00, 0x19, 0xfa); // ESC p — buka laci kas

  return Uint8Array.from(bytes);
}
