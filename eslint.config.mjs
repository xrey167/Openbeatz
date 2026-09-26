import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/node_modules/**",
      ".codex-artifacts/**",
      ".tmp-odoo-*/**",
      "outputs/**",
      "odoo_addons/**/static/**/*.js",
      "infra/analytics/validate-migration-layout.mjs",
      "**/*.test.mjs",
      "scripts/**/*.mjs",
      "eslint.config.mjs",
      "prettier.config.mjs",
      "vitest.config.mts"
    ]
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-floating-promises": "error"
    },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    }
  }
);
