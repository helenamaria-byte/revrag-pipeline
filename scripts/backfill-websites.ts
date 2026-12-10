// Fill companies.website (origin only) from the verified Google Play app's developer website, where empty.
// Usage: npx tsx scripts/backfill-websites.ts [ids...]
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { q } from "../src/lib/db";
import { playDetails, originOf } from "../src/lib/stores";

(async () => {
  const ids = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const rows = await q<{ id: number; name: string; store_id: string }>(
    `SELECT DISTINCT ON (c.id) c.id, c.name, a.store_id FROM companies c
     JOIN apps a ON a.company_id=c.id AND a.store='play' AND a.verified_match
     WHERE (c.website IS NULL OR c.website='') ${ids.length ? "AND c.id = ANY($1)" : ""}
     ORDER BY c.id, a.id`,
    ids.length ? [ids] : [],
  );
  let i = 0, filled = 0, missing = 0, failed = 0;
  const worker = async () => {
    while (i < rows.length) {
      const r = rows[i++];
      try {
        const d = await playDetails(r.store_id);
        const origin = originOf(d.developer_website);
        if (!origin) { missing++; console.log(`-  ${r.name}: no developer website on Play`); continue; }
        await q(`UPDATE companies SET website=$2 WHERE id=$1 AND (website IS NULL OR website='')`, [r.id, origin]);
        filled++;
        console.log(`ok ${r.name}: ${origin}`);
      } catch (e) {
        failed++;
        console.log(`!! ${r.name}: ${(e as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`${rows.length} companies without a website; filled ${filled}, no website on Play ${missing}, failed ${failed}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
