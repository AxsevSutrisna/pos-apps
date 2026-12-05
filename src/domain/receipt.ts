// Penyusunan isi struk, digerakkan ReceiptConfig (lihat domain/types). Bebas DOM.
//   receiptRows()       → urutan baris teks + penanda logo (dipakai preview & printer)
//   formatReceiptText()  → teks polos (baris digabung; logo diabaikan)
// Perakitan byte ESC/POS + raster logo ada di services/printing.ts (butuh DOM).

import {
  DEFAULT_RECEIPT_CONFIG,
  normalizeSectionOrder,
  type CashSessionSummary,
  type PayMethod,
  type ReceiptConfig,
  type ReceiptSectionKey,
} from "./types";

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
  footer?: string; // bila diisi → menimpa footerText config (mis. struk uji)
  isCopy?: boolean; // true saat cetak ulang dari riwayat → tampilkan penanda salinan
}

/** Satu baris teks, atau penanda tempat logo dicetak. */
export type ReceiptRow = string | { logo: true };

function rp(n: number): string {
  return new Intl.NumberFormat("id-ID").format(n ?? 0);
}

function trunc(s: string, width: number): string {
  return s.length > width ? s.slice(0, width) : s;
}

function center(s: string, width: number): string {
  const t = trunc(s, width);
  const pad = Math.max(0, Math.floor((width - t.length) / 2));
  return " ".repeat(pad) + t;
}

function leftRight(left: string, right: string, width: number): string {
  if (left.length + right.length >= width) return (left + " " + right).slice(0, width);
  const space = Math.max(1, width - left.length - right.length);
  return left + " ".repeat(space) + right;
}

/** Baris teks untuk sebuah bagian (kosong → bagian disembunyikan). */
function sectionLines(
  key: Exclude<ReceiptSectionKey, "logo">,
  d: ReceiptData,
  config: ReceiptConfig,
): string[] {
  const W = config.paperWidth;
  const L = config.labels;
  const head = (s: string) => (config.headerAlign === "center" ? center(s, W) : trunc(s, W));
  const out: string[] = [];

  switch (key) {
    case "header": {
      out.push(head(d.store.name));
      if (config.showAddress && d.store.address) out.push(head(d.store.address));
      if (config.showPhone && d.store.phone) out.push(head(d.store.phone));
      for (const ln of config.headerExtra.split("\n")) if (ln.trim()) out.push(head(ln.trim()));
      return out;
    }
    case "info": {
      if (d.isCopy) out.push(center("*** SALINAN STRUK ***", W));
      if (config.show.number) out.push(trunc(`${L.number}: ${d.number}`, W));
      if (config.show.dateTime) out.push(trunc(`${L.dateTime}: ${d.at.toLocaleString("id-ID")}`, W));
      if (config.show.cashier && d.cashier) out.push(trunc(`${L.cashier}: ${d.cashier}`, W));
      return out;
    }
    case "items": {
      for (const it of d.items) {
        if (config.itemLayout === "one-line") {
          const right = rp(it.lineTotal);
          const left = config.show.itemDetail ? `${it.qty}x ${it.name}` : it.name;
          out.push(leftRight(trunc(left, Math.max(1, W - right.length - 1)), right, W));
        } else {
          out.push(trunc(it.name, W));
          out.push(
            config.show.itemDetail
              ? leftRight(`  ${it.qty} x ${rp(it.price)}`, rp(it.lineTotal), W)
              : leftRight("", rp(it.lineTotal), W),
          );
        }
      }
      return out;
    }
    case "totals": {
      if (config.show.subtotal) out.push(leftRight(L.subtotal, rp(d.subtotal), W));
      if (config.show.discount && d.discount > 0) out.push(leftRight(L.discount, `-${rp(d.discount)}`, W));
      if (config.show.tax && d.tax > 0) out.push(leftRight(L.tax, rp(d.tax), W));
      out.push(leftRight(L.total, rp(d.total), W));
      if (config.show.payments) for (const p of d.payments) out.push(leftRight(p.method, rp(p.amount), W));
      if (config.show.change) out.push(leftRight(L.change, rp(d.change), W));
      return out;
    }
    case "footer": {
      const src = d.footer ?? config.footerText;
      for (const ln of src.split("\n")) if (ln.trim()) out.push(center(ln.trim(), W));
      return out;
    }
  }
}

/** Baris struk sesuai urutan bagian, dengan pemisah antar blok teks & penanda logo. */
export function receiptRows(
  d: ReceiptData,
  config: ReceiptConfig = DEFAULT_RECEIPT_CONFIG,
): ReceiptRow[] {
  const W = config.paperWidth;
  const divider = "-".repeat(W);
  const rows: ReceiptRow[] = [];
  let prevWasText = false;

  for (const key of normalizeSectionOrder(config.sectionOrder)) {
    if (key === "logo") {
      if (config.showLogo && config.logoDataUrl) {
        rows.push({ logo: true });
        prevWasText = false;
      }
      continue;
    }
    const lines = sectionLines(key, d, config);
    if (!lines.length) continue;
    if (prevWasText) rows.push(divider);
    rows.push(...lines);
    prevWasText = true;
  }
  return rows;
}

/** Teks polos struk (logo diabaikan) — untuk pratinjau teks & isi struk di layar. */
export function formatReceiptText(
  d: ReceiptData,
  config: ReceiptConfig = DEFAULT_RECEIPT_CONFIG,
): string {
  return receiptRows(d, config)
    .filter((r): r is string => typeof r === "string")
    .join("\n");
}

export interface ZReportData {
  store: { name: string; address?: string; phone?: string };
  summary: CashSessionSummary;
}

const Z_METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  CARD: "Kartu",
};

/** Susun baris Laporan Z (rekap shift kas) sesuai lebar kertas thermal (32 atau 48 kolom). */
export function formatZReportRows(
  data: ZReportData,
  paperWidth: 32 | 48 = 32,
): string[] {
  const W = paperWidth;
  const divider = "-".repeat(W);
  const { store, summary } = data;
  const s = summary.session;
  const fmtAt = (iso: string) => new Date(iso).toLocaleString("id-ID");

  const out: string[] = [center(store.name, W)];
  if (store.address) out.push(center(store.address, W));
  if (store.phone) out.push(center(store.phone, W));
  out.push(divider);
  out.push(center("LAPORAN Z / REKAP SHIFT", W));
  out.push(divider);

  out.push(trunc(`Status: ${s.status === "CLOSED" ? "DITUTUP" : "TERBUKA"}`, W));
  out.push(trunc(`Buka  : ${fmtAt(s.openedAt)}`, W));
  if (s.openedByName) out.push(trunc(`Kasir : ${s.openedByName}`, W));
  if (s.closedAt) out.push(trunc(`Tutup : ${fmtAt(s.closedAt)}`, W));
  if (s.closedByName) out.push(trunc(`Oleh  : ${s.closedByName}`, W));

  out.push(divider);
  out.push(leftRight("Transaksi", String(summary.salesCount), W));
  for (const m of summary.byMethod) {
    out.push(leftRight(`${Z_METHOD_LABEL[m.method] ?? m.method} (${m.count}x)`, rp(m.amount), W));
  }

  out.push(divider);
  out.push(leftRight("Kas awal", rp(s.openingFloat), W));
  out.push(leftRight("Jual tunai", rp(summary.cashSales), W));
  out.push(leftRight("Kas masuk", rp(summary.cashIn), W));
  out.push(leftRight("Kas keluar", `-${rp(summary.cashOut)}`, W));
  out.push(leftRight("Perkiraan", rp(summary.expectedCash), W));

  if (s.status === "CLOSED" && s.countedCash != null) {
    out.push(leftRight("Dihitung", rp(s.countedCash), W));
    const v = summary.variance ?? s.countedCash - summary.expectedCash;
    const vStr = v === 0 ? "0 (Pas)" : `${v > 0 ? "+" : "-"}${rp(Math.abs(v))}`;
    out.push(leftRight("Selisih", vStr, W));
  }

  if (s.note) {
    out.push(divider);
    out.push(trunc(`Catatan: ${s.note}`, W));
  }
  out.push(divider);
  out.push(trunc(`Cetak: ${new Date().toLocaleString("id-ID")}`, W));
  return out;
}

/** Teks polos Laporan Z untuk pratinjau layar & dialog cetak sistem. */
export function formatZReportText(
  data: ZReportData,
  paperWidth: 32 | 48 = 32,
): string {
  return formatZReportRows(data, paperWidth).join("\n");
}
