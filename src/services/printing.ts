import { isTauri } from "@/data/repo";
import { DEFAULT_RECEIPT_CONFIG, type PrinterConfig, type ReceiptConfig } from "@/domain/types";
import { receiptRows, type ReceiptData } from "@/domain/receipt";

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Lebar cetak printer dalam dot: 58mm ≈ 384, 80mm ≈ 576. */
function widthDots(paperWidth: number): number {
  return paperWidth === 48 ? 576 : 384;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar logo"));
    img.src = src;
  });
}

/**
 * Ubah data URL logo menjadi perintah raster ESC/POS (GS v 0), monokrom,
 * dipusatkan pada lebar cetak. Ambang luminansi 0.5; piksel transparan = putih.
 */
async function logoRaster(dataUrl: string, maxDots: number): Promise<number[]> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxDots / (img.width || maxDots));
  const w = Math.max(1, Math.round((img.width || maxDots) * scale));
  const h = Math.min(600, Math.max(1, Math.round((img.height || 1) * scale)));

  const canvas = document.createElement("canvas");
  canvas.width = maxDots;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, Math.floor((maxDots - w) / 2), 0, w, h);
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const bytesPerRow = Math.ceil(maxDots / 8);
  const out: number[] = [
    GS,
    0x76,
    0x30,
    0x00,
    bytesPerRow & 0xff,
    (bytesPerRow >> 8) & 0xff,
    h & 0xff,
    (h >> 8) & 0xff,
  ];
  for (let y = 0; y < h; y++) {
    for (let bx = 0; bx < bytesPerRow; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        if (x < maxDots) {
          const i = (y * canvas.width + x) * 4;
          const alpha = px[i + 3];
          const lum = alpha < 128 ? 255 : 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          if (lum < 128) byte |= 0x80 >> bit; // bit 1 = titik hitam
        }
      }
      out.push(byte);
    }
  }
  return out;
}

/** Rakit seluruh byte struk (init + baris teks + logo raster + potong + laci). */
async function buildBytes(
  data: ReceiptData,
  config: ReceiptConfig,
  openDrawer: boolean,
): Promise<number[]> {
  const bytes: number[] = [ESC, 0x40]; // inisialisasi
  const pushText = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff);
  };

  for (const row of receiptRows(data, config)) {
    if (typeof row === "string") {
      pushText(row);
      bytes.push(LF);
    } else if (config.logoDataUrl) {
      bytes.push(ESC, 0x61, 0x01); // rata tengah
      bytes.push(...(await logoRaster(config.logoDataUrl, widthDots(config.paperWidth))));
      bytes.push(ESC, 0x61, 0x00); // kembali rata kiri
      bytes.push(LF);
    }
  }

  bytes.push(LF, LF, LF, GS, 0x56, 0x00); // potong kertas (full cut)
  if (openDrawer) bytes.push(ESC, 0x70, 0x00, 0x19, 0xfa); // buka laci kas
  return bytes;
}

/**
 * Cetak struk ke printer thermal. Frontend menyusun byte ESC/POS, lalu command
 * Rust `print_receipt` yang mengirimnya via TCP. Hanya berfungsi di aplikasi
 * desktop (Tauri); di browser akan melempar pesan yang jelas.
 */
export async function printReceipt(
  data: ReceiptData,
  printer: PrinterConfig | null,
  config: ReceiptConfig = DEFAULT_RECEIPT_CONFIG,
  copies = 1,
): Promise<void> {
  if (!printer || !printer.host.trim()) {
    throw new Error("Printer belum dikonfigurasi (Pengaturan → Printer).");
  }
  if (!isTauri()) {
    throw new Error("Cetak hanya tersedia di aplikasi desktop.");
  }
  const one = await buildBytes(data, config, printer.openDrawer);
  const n = Math.min(3, Math.max(1, Math.round(copies)));
  const bytes = n === 1 ? one : Array.from({ length: n }).flatMap(() => one);
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("print_receipt", {
    host: printer.host.trim(),
    port: printer.port || 9100,
    data: bytes,
  });
}

/**
 * Cetak struk lewat dialog printer sistem operasi (window.print) — pengguna
 * bisa memilih printer biasa / A4 atau "Simpan sebagai PDF". Struk dirender
 * sebagai teks monospace di area khusus cetak (lihat @media print di index.css).
 */
export function printReceiptSystem(text: string): void {
  const area = document.createElement("div");
  area.className = "receipt-print-area";
  area.style.cssText = "position:fixed;left:-10000px;top:0;";
  const pre = document.createElement("pre");
  pre.textContent = text;
  area.appendChild(pre);
  document.body.appendChild(area);

  const cleanup = () => {
    area.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Jaring pengaman bila event afterprint tak terpicu.
  window.setTimeout(cleanup, 3000);
}
