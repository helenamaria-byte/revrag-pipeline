// Recompute pipeline stage + blockers for every company. Usage: npm run readiness
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { recomputeAll } from "../src/lib/readiness";

(async () => {
  const counts = await recomputeAll();
  console.log("Companies per stage:");
  for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(18)} ${v}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
