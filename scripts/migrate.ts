// Apply db/migrations/*.sql to the Neon database in DATABASE_URL.
// Usage: npm run db:migrate
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true }); // same as `import "dotenv/config"`; never overrides values from .env.local

import { migrate, hasDb } from "../src/lib/db";

async function main() {
  if (!hasDb()) {
    console.error("DATABASE_URL is not set. Add your Neon pooled connection string to .env.local (see .env.example).");
    process.exit(1);
  }
  const applied = await migrate();
  console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database is up to date (no new migrations).");
}

main().catch((e) => {
  console.error("Migration failed:", (e as Error).message);
  process.exit(1);
});
