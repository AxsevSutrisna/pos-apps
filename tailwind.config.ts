import type { Config } from "tailwindcss";

/**
 * Design tokens POS Kasir.
 *
 * Warna semantik (app/card/subtle/line/ink) memakai CSS variable yang berganti
 * mengikuti tema (lihat src/index.css) — jadi komponen TIDAK perlu varian `dark:`.
 * Warna brand/status (brand/danger/warning) tetap (hue sama di terang & gelap).
 *
 * Spacing & radius mengikuti skala bawaan Tailwind = grid 4px
 * (1=4px, 2=8, 3=12, 4=16, 6=24, 8=32 …). Pakai kelipatan ini secara konsisten.
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  // Dark mode opt-in via <html data-theme="dark"> (default = terang).
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Inter Variable"',
          "Inter",
          "ui-sans-serif",
          "system-ui",
          '"Segoe UI Variable"',
          '"Segoe UI"',
          "sans-serif",
        ],
      },
      colors: {
        // Netral semantik — bernilai via CSS variable (berganti per tema).
        app: "rgb(var(--app) / <alpha-value>)", // canvas / area katalog (putih)
        panel: "rgb(var(--panel) / <alpha-value>)", // permukaan sekunder (topbar/cart)
        card: "rgb(var(--card) / <alpha-value>)", // kartu (dibeda via border+shadow)
        subtle: "rgb(var(--subtle) / <alpha-value>)", // area samar (input, chip, hover)
        line: "rgb(var(--line) / <alpha-value>)", // garis/border
        ink: {
          DEFAULT: "rgb(var(--ink) / <alpha-value>)", // teks utama
          muted: "rgb(var(--ink-muted) / <alpha-value>)", // teks sekunder
          faint: "rgb(var(--ink-faint) / <alpha-value>)", // teks tersier/placeholder
        },
        // Brand (aksi utama, 10%) = Emerald "uang/sukses".
        brand: {
          50: "#ecfdf5",
          100: "#d1fae5",
          200: "#a7f3d0",
          300: "#6ee7b7",
          400: "#34d399",
          500: "#10b981",
          600: "#059669",
          700: "#047857",
          800: "#065f46",
          900: "#064e3b",
          950: "#022c22",
          DEFAULT: "#059669",
        },
      },
      boxShadow: {
        // Bayangan lembut & profesional (tidak "berat").
        card: "0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.06)",
        pop: "0 12px 32px -12px rgb(15 23 42 / 0.28)",
        brand: "0 8px 20px -8px rgb(5 150 105 / 0.45)",
      },
    },
  },
  plugins: [],
} satisfies Config;
