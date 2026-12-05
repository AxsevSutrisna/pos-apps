// Encoder Code128-B → SVG (tanpa dependensi). Code128-B mencakup ASCII 32..126
// (huruf + angka + simbol) sehingga cocok untuk SKU maupun barcode numerik.
// Dipakai untuk mencetak label rak/harga.

// 107 pola lebar bar/spasi (indeks 0..106). Tiap karakter = 6 angka lebar modul
// (bar, spasi, bar, …) kecuali Stop (106) yang 7 angka.
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const STOP = 106;

/** Simbol-simbol Code128-B untuk sebuah teks (Start B + data + checksum + Stop). */
function encode(data: string): number[] {
  const codes: number[] = [START_B];
  let sum = START_B;
  for (let i = 0; i < data.length; i++) {
    const val = data.charCodeAt(i) - 32; // ASCII 32..126 → 0..94
    codes.push(val);
    sum += val * (i + 1);
  }
  codes.push(sum % 103); // checksum
  codes.push(STOP);
  return codes;
}

/**
 * SVG barcode Code128-B untuk `value`. Mengembalikan "" bila value kosong /
 * tak ada karakter yang bisa di-encode. `moduleWidth` = lebar 1 modul (px),
 * `height` = tinggi bar (px).
 */
export function barcode128SVG(
  value: string,
  opts?: { height?: number; moduleWidth?: number },
): string {
  const clean = [...(value ?? "")]
    .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126)
    .join("");
  if (!clean) return "";

  const mw = opts?.moduleWidth ?? 1.4;
  const height = opts?.height ?? 44;
  const codes = encode(clean);

  let x = 0;
  const rects: string[] = [];
  for (const code of codes) {
    const pat = PATTERNS[code];
    let isBar = true;
    for (const ch of pat) {
      const w = Number(ch) * mw;
      if (isBar) {
        rects.push(
          `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}"/>`,
        );
      }
      x += w;
      isBar = !isBar;
    }
  }

  const total = x.toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total}" height="${height}" fill="#000" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet">${rects.join("")}</svg>`;
}
