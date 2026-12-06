// Mesin promo — FUNGSI MURNI (tanpa DB/UI, mudah diuji). Semua nilai uang Int Rupiah.
//
// Jenis promo tingkat-nota yang didukung sekarang:
//  - ORDER_PERCENT: potongan X% dari nilai belanja (dengan cap opsional)
//  - ORDER_AMOUNT : potongan Rp tetap
// Keduanya bisa:
//  - otomatis (code = null) atau voucher (butuh kode, dimasukkan kasir)
//  - dijadwalkan: rentang tanggal, hari dalam minggu, dan jam (happy hour)
//  - bersyarat minimal belanja (minSpend)

export type PromoKind = "ORDER_PERCENT" | "ORDER_AMOUNT" | "BUY_X_GET_Y";

export interface Promo {
  id: string;
  name: string;
  kind: PromoKind;
  value: number; // persen (1..100) untuk ORDER_PERCENT; Rupiah untuk ORDER_AMOUNT; 0 utk BXGY
  minSpend: number; // syarat minimal belanja (0 = tanpa syarat)
  maxDiscount: number; // batas maksimal potongan untuk persen (0 = tanpa batas)
  code: string | null; // null = otomatis; terisi = voucher (butuh kode)
  startDate: string | null; // YYYY-MM-DD (inklusif)
  endDate: string | null; // YYYY-MM-DD (inklusif)
  daysOfWeek: number[]; // 0=Minggu .. 6=Sabtu; kosong = semua hari
  startTime: string | null; // "HH:MM" (happy hour)
  endTime: string | null; // "HH:MM"
  priority: number; // tie-break promo otomatis (makin besar makin diutamakan)
  isActive: boolean;
  createdAt: string;
  // --- BUY_X_GET_Y (beli varian X → hadiah varian Y dengan diskon) ---
  buyVariantId: string | null; // varian pemicu
  buyQty: number; // jumlah beli per bundel
  getVariantId: string | null; // varian hadiah (boleh = buyVariantId)
  getQty: number; // jumlah hadiah per bundel
  getDiscountPct: number; // 0..100 (100 = gratis)
}

/** Baris keranjang ringkas untuk evaluasi promo item-level (BXGY). */
export interface PromoCartLine {
  variantId: string;
  price: number; // harga per satuan terjual
  qty: number;
}

function localYmd(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function minutesOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

function parseHm(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Apakah promo sedang berlaku pada waktu `now` (aktif + dalam jadwal)? */
export function isPromoLive(p: Promo, now: Date): boolean {
  if (!p.isActive) return false;
  const ymd = localYmd(now);
  if (p.startDate && ymd < p.startDate) return false;
  if (p.endDate && ymd > p.endDate) return false;
  if (p.daysOfWeek.length > 0 && !p.daysOfWeek.includes(now.getDay())) return false;
  const start = p.startTime ? parseHm(p.startTime) : null;
  const end = p.endTime ? parseHm(p.endTime) : null;
  if (start != null && end != null) {
    const t = minutesOfDay(now);
    // Dukung rentang yang melewati tengah malam (mis. 22:00–02:00).
    const within = start <= end ? t >= start && t <= end : t >= start || t <= end;
    if (!within) return false;
  }
  return true;
}

/** Potongan BXGY dari isi keranjang (0 bila tak ada bundel yang memenuhi). */
function bxgyDiscount(p: Promo, lines: PromoCartLine[]): number {
  if (!p.buyVariantId || !p.getVariantId || p.buyQty <= 0 || p.getQty <= 0) return 0;
  const buyQtyTotal = lines
    .filter((l) => l.variantId === p.buyVariantId)
    .reduce((s, l) => s + l.qty, 0);
  const getLines = lines.filter((l) => l.variantId === p.getVariantId);
  const getQtyTotal = getLines.reduce((s, l) => s + l.qty, 0);
  if (buyQtyTotal <= 0 || getQtyTotal <= 0) return 0;

  let rewardUnits: number;
  if (p.buyVariantId === p.getVariantId) {
    // Varian sama: tiap (beli+hadiah) unit menghasilkan `getQty` unit berdiskon.
    const bundle = p.buyQty + p.getQty;
    rewardUnits = Math.floor(buyQtyTotal / bundle) * p.getQty;
  } else {
    const bundles = Math.floor(buyQtyTotal / p.buyQty);
    rewardUnits = Math.min(bundles * p.getQty, getQtyTotal);
  }
  if (rewardUnits <= 0) return 0;
  // Praktik ritel: yang berdiskon adalah unit termurah dari varian hadiah di keranjang.
  const unitPrice = Math.min(...getLines.map((l) => l.price));
  const pct = Math.max(0, Math.min(100, p.getDiscountPct));
  return Math.round(rewardUnits * unitPrice * (pct / 100));
}

/** Besar potongan promo untuk belanja `subtotal` (0 bila tak memenuhi syarat). */
export function promoDiscount(p: Promo, subtotal: number, lines: PromoCartLine[] = []): number {
  if (subtotal <= 0) return 0;
  if (p.minSpend > 0 && subtotal < p.minSpend) return 0;
  if (p.kind === "BUY_X_GET_Y") return Math.min(bxgyDiscount(p, lines), subtotal);
  let disc =
    p.kind === "ORDER_PERCENT"
      ? Math.round((subtotal * Math.max(0, Math.min(100, p.value))) / 100)
      : Math.max(0, Math.round(p.value));
  if (p.kind === "ORDER_PERCENT" && p.maxDiscount > 0) disc = Math.min(disc, p.maxDiscount);
  return Math.min(disc, subtotal); // tak melebihi belanja
}

/** Promo OTOMATIS terbaik (potongan terbesar; seri → prioritas lebih tinggi). */
export function bestAutoPromo(
  promos: Promo[],
  subtotal: number,
  now: Date,
  lines: PromoCartLine[] = [],
): { promo: Promo; discount: number } | null {
  let best: { promo: Promo; discount: number } | null = null;
  for (const p of promos) {
    if (p.code) continue; // voucher tidak otomatis
    if (!isPromoLive(p, now)) continue;
    const discount = promoDiscount(p, subtotal, lines);
    if (discount <= 0) continue;
    if (
      !best ||
      discount > best.discount ||
      (discount === best.discount && p.priority > best.promo.priority)
    ) {
      best = { promo: p, discount };
    }
  }
  return best;
}

export type VoucherResult =
  | { ok: true; promo: Promo; discount: number }
  | { ok: false; error: string };

/** Validasi & hitung voucher berdasarkan kode (case-insensitive). */
export function applyVoucher(
  promos: Promo[],
  code: string,
  subtotal: number,
  now: Date,
  lines: PromoCartLine[] = [],
): VoucherResult {
  const norm = code.trim().toLowerCase();
  if (!norm) return { ok: false, error: "Masukkan kode voucher" };
  const p = promos.find((x) => x.code && x.code.trim().toLowerCase() === norm);
  if (!p) return { ok: false, error: "Kode voucher tidak ditemukan" };
  if (!isPromoLive(p, now)) return { ok: false, error: "Voucher tidak berlaku saat ini" };
  if (p.minSpend > 0 && subtotal < p.minSpend)
    return { ok: false, error: `Minimal belanja belum terpenuhi untuk voucher ini` };
  const discount = promoDiscount(p, subtotal, lines);
  if (discount <= 0) return { ok: false, error: "Voucher tidak memberi potongan pada belanja ini" };
  return { ok: true, promo: p, discount };
}
