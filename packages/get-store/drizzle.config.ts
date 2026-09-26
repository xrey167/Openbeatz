import { defineConfig } from "drizzle-kit";

const connectionString = process.env.GET_STORE_MIGRATIONS_DATABASE_URL;

if (connectionString === undefined || connectionString.trim() === "")
  throw new Error("GET_STORE_MIGRATIONS_DATABASE_URL must be set to run GET Store migrations.");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: connectionString },
  strict: true,
  verbose: true
});
