// Mesin promo — FUNGSI MURNI (tanpa DB/UI, mudah diuji). Semua nilai uang Int Rupiah.
//
// Jenis promo tingkat-nota yang didukung sekarang:
//  - ORDER_PERCENT: potongan X% dari nilai belanja (dengan cap opsional)
//  - ORDER_AMOUNT : potongan Rp tetap
// Keduanya bisa:
//  - otomatis (code = null) atau voucher (butuh kode, dimasukkan kasir)
//  - dijadwalkan: rentang tanggal, hari dalam minggu, dan jam (happy hour)
//  - bersyarat minimal belanja (minSpend)

export type PromoKind = "ORDER_PERCENT" | "ORDER_AMOUNT";

export interface Promo {
  id: string;
  name: string;
  kind: PromoKind;
  value: number; // persen (1..100) untuk ORDER_PERCENT; Rupiah untuk ORDER_AMOUNT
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

/** Besar potongan promo untuk belanja `subtotal` (0 bila tak memenuhi syarat). */
export function promoDiscount(p: Promo, subtotal: number): number {
  if (subtotal <= 0) return 0;
  if (p.minSpend > 0 && subtotal < p.minSpend) return 0;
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
): { promo: Promo; discount: number } | null {
  let best: { promo: Promo; discount: number } | null = null;
  for (const p of promos) {
    if (p.code) continue; // voucher tidak otomatis
    if (!isPromoLive(p, now)) continue;
    const discount = promoDiscount(p, subtotal);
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
): VoucherResult {
  const norm = code.trim().toLowerCase();
  if (!norm) return { ok: false, error: "Masukkan kode voucher" };
  const p = promos.find((x) => x.code && x.code.trim().toLowerCase() === norm);
  if (!p) return { ok: false, error: "Kode voucher tidak ditemukan" };
  if (!isPromoLive(p, now)) return { ok: false, error: "Voucher tidak berlaku saat ini" };
  if (p.minSpend > 0 && subtotal < p.minSpend)
    return { ok: false, error: `Minimal belanja belum terpenuhi untuk voucher ini` };
  const discount = promoDiscount(p, subtotal);
  if (discount <= 0) return { ok: false, error: "Voucher tidak memberi potongan pada belanja ini" };
  return { ok: true, promo: p, discount };
}
