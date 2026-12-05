import { defineConfig } from "vitest/config";
import { fileURLToPath, URL } from "node:url";

// Konfigurasi test terpisah dari Vite app agar `npm run dev`/`build` tak berubah.
// Alias "@" disamakan dengan vite.config.ts agar impor domain/data tetap jalan.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
