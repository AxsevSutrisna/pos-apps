import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Konfigurasi Vite untuk SPA React yang nanti dibungkus Tauri.
// base: "./" penting agar aset dimuat lewat path relatif di dalam shell Tauri.
export default defineConfig({
  plugins: [react()],
  base: "./",
  // Biarkan log Tauri (cargo) tidak terhapus oleh Vite.
  clearScreen: false,
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Tauri memakai port tetap saat dev.
  server: {
    port: 5173,
    strictPort: true,
    // JANGAN awasi folder Rust: `src-tauri/target` berisi .dll yang dikunci
    // linker saat `cargo run` → chokidar error EBUSY dan mematikan dev.
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { outDir: "dist", target: "es2022", sourcemap: false },
});
