import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@openbeatz/analytics-core": fileURLToPath(
        new URL("./packages/analytics-core/src/index.ts", import.meta.url)
      )
    }
  },
  test: {
    include: ["packages/*/src/**/*.test.{ts,mjs}"],
    coverage: { reporter: ["text", "html"] }
  }
});
