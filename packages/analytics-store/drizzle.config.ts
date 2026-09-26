import { defineConfig } from "drizzle-kit";

const migrationDatabaseUrl = process.env.ANALYTICS_MIGRATIONS_DATABASE_URL;

if (!migrationDatabaseUrl) {
  throw new Error(
    "Set ANALYTICS_MIGRATIONS_DATABASE_URL to the dedicated database-owner connection before running Drizzle."
  );
}

/**
 * The store uses an auditable SQL-first migration because its RLS policies,
 * schema roles and reporting views are PostgreSQL-specific. Drizzle runs the
 * files in `migrations/`; public TypeScript contracts intentionally do not
 * import a database driver.
 */
export default defineConfig({
  dialect: "postgresql",
  // Keep migration generation coupled to the canonical table metadata, not
  // the package barrel that also exports runtime contracts and adapters.
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: {
    url: migrationDatabaseUrl
  }
});
