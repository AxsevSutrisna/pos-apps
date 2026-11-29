/** Format angka Rupiah, mis. 15000 -> "Rp15.000". */
export function formatRupiah(n: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n ?? 0);
}

/** Nomor nota harian: INV-YYYYMMDD-####  (sequence dihitung di repo). */
export function invoiceNumber(date: Date, sequenceToday: number): string {
  return `INV-${ymd(date)}-${String(sequenceToday).padStart(4, "0")}`;
}

/** Nomor nota pembelian harian: PB-YYYYMMDD-### (sequence dihitung di repo). */
export function purchaseNumber(date: Date, sequenceToday: number): string {
  return `PB-${ymd(date)}-${String(sequenceToday).padStart(3, "0")}`;
}

function ymd(date: Date): string {
  return (
    `${date.getFullYear()}` +
    `${String(date.getMonth() + 1).padStart(2, "0")}` +
    `${String(date.getDate()).padStart(2, "0")}`
  );
}
