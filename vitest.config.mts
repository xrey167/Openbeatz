import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.{ts,mjs}"],
    coverage: { reporter: ["text", "html"] }
  }
});
