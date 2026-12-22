import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    host: true,
    port: 5173,
    // Arena preview proxies requests through a generated sandbox hostname.
    allowedHosts: true,
  },
  build: {
    target: "es2020",
    outDir: "dist",
    sourcemap: false,
    // Babylon грузится ленивым чанком после HUD; 5 МБ в отдельном файле — ожидаемо.
    chunkSizeWarningLimit: 5500,
    rollupOptions: {
      output: {
        manualChunks: {
          babylon: ["@babylonjs/core"],
        },
      },
    },
  },
});
