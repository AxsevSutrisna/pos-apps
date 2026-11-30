// Util CSV ringan (tanpa dependensi) untuk impor/ekspor produk massal.
// Mendukung field berkutip ganda (RFC4180-ish), escape "" , koma, newline.
// Semua teks diperlakukan UTF-8; ekspor menambahkan BOM agar Excel membaca
// huruf Indonesia dengan benar.

/** Parse teks CSV → array baris (tiap baris array sel string). */
export function parseCSV(input: string): string[][] {
  let text = input;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // buang BOM

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ",") {
      pushField();
      i++;
      continue;
    }
    if (c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      pushRow();
      i++;
      continue;
    }
    field += c;
    i++;
  }
  // Baris terakhir (bila file tak diakhiri newline).
  if (field.length > 0 || row.length > 0) pushRow();

  // Buang baris yang sepenuhnya kosong.
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

/** Bangun teks CSV dari baris sel. Field dikutip hanya bila perlu. */
export function toCSV(rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

/** Picu unduhan file teks di webview (Blob + anchor). BOM default agar Excel UTF-8. */
export function downloadText(filename: string, text: string, withBom = true): void {
  const blob = new Blob([withBom ? "﻿" + text : text], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
