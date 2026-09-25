import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@openbeatz/integration-core": fileURLToPath(
        new URL("./packages/integration-core/src/index.ts", import.meta.url)
      ),
      "@openbeatz/analytics-core": fileURLToPath(
        new URL("./packages/analytics-core/src/index.ts", import.meta.url)
      )
    }
  },
  test: {
    include: [
      "packages/*/src/**/*.test.{ts,mjs}",
      "scripts/odoo-ob26-audit.test.mjs",
      "scripts/odoo-demo-smoke.test.mjs"
    ],
    coverage: { reporter: ["text", "html"] }
  }
});
