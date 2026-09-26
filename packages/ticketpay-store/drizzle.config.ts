import { defineConfig } from "drizzle-kit";

const connectionString = process.env.TICKETPAY_STORE_MIGRATIONS_DATABASE_URL;

if (connectionString === undefined || connectionString.trim() === "")
  throw new Error(
    "TICKETPAY_STORE_MIGRATIONS_DATABASE_URL must be set to run TicketPAY Store migrations."
  );

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: connectionString },
  strict: true,
  verbose: true
});
