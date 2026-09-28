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
      ),
      "@openbeatz/get-client": fileURLToPath(
        new URL("./packages/get-client/src/index.ts", import.meta.url)
      ),
      "@openbeatz/ticketpay-client": fileURLToPath(
        new URL("./packages/ticketpay-client/src/index.ts", import.meta.url)
      ),
      "@openbeatz/analytics-store": fileURLToPath(
        new URL("./packages/analytics-store/src/index.ts", import.meta.url)
      ),
      "@openbeatz/ticketpay-to-analytics": fileURLToPath(
        new URL("./packages/ticketpay-to-analytics/src/index.ts", import.meta.url)
      ),
      "@openbeatz/analytics-sync-service": fileURLToPath(
        new URL("./packages/analytics-sync-service/src/index.ts", import.meta.url)
      ),
      "@openbeatz/analytics-admin-api": fileURLToPath(
        new URL("./packages/analytics-admin-api/src/index.ts", import.meta.url)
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
