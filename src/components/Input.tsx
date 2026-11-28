import type { InputHTMLAttributes } from "react";

/** Input teks dengan onChange yang langsung memberi string. */
export function Input({
  value,
  onChange,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
      {...rest}
    />
  );
}
