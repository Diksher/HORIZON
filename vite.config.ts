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
  },
});
