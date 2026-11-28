/** Baris label kiri + nilai kanan (ringkasan pembayaran). */
export function SummaryRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between">
      <span className={strong ? "font-semibold" : "text-slate-500"}>{label}</span>
      <span className={strong ? "text-lg font-bold" : ""}>{value}</span>
    </div>
  );
}
