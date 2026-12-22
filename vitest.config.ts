import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // e2e-сценарии Playwright лежат в tests/e2e и запускаются отдельно.
    include: ["tests/**/*.test.ts"],
    environment: "node",
    restoreMocks: true,
  },
});
