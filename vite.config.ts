import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Konfigurasi Vite untuk SPA React yang nanti dibungkus Tauri.
// base: "./" penting agar aset dimuat lewat path relatif di dalam shell Tauri.
export default defineConfig({
  plugins: [react()],
  base: "./",
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Tauri memakai port tetap saat dev.
  server: { port: 5173, strictPort: true },
  build: { outDir: "dist", target: "es2022", sourcemap: false },
});
