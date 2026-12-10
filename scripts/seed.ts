// Apply migrations, then insert the seed companies and their pipeline rows.
// Usage: npm run db:seed
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true }); // same as `import "dotenv/config"`; never overrides values from .env.local

import { migrate, hasDb } from "../src/lib/db";
import { seedCompanies } from "../src/lib/seed";
import { SEED_COMPANIES } from "../src/lib/constants";

async function main() {
  if (!hasDb()) {
    console.error("DATABASE_URL is not set. Add your Neon pooled connection string to .env.local (see .env.example).");
    process.exit(1);
  }
  const applied = await migrate();
  console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database is up to date (no new migrations).");
  const n = await seedCompanies();
  console.log(`Seeded ${n} new companies (${SEED_COMPANIES.length - n} already present). Pipeline rows ensured at stage 'new'.`);
}

main().catch((e) => {
  console.error("Seed failed:", (e as Error).message);
  process.exit(1);
});
