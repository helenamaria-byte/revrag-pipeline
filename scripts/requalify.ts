// Re-run store data (incl. review velocity), pass/fail and score for every company, without new Gemini searches.
// Usage: npm run requalify
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { q } from "../src/lib/db";
import { getIcp } from "../src/lib/settings";
import { stepApps, stepQualify, stepScore } from "../src/lib/pipeline";

(async () => {
  const icp = await getIcp();
  const companies = await q<{ id: number; name: string; aliases: string[]; segment: string }>(`SELECT id, name, aliases, segment FROM companies ORDER BY id`);
  let i = 0;
  const worker = async () => {
    while (i < companies.length) {
      const c = companies[i++];
      try {
        await stepApps(c);
        const r = await stepQualify(c, icp);
        if (r !== "stop") await stepScore(c, icp);
        const v = await q(`SELECT verdict FROM qualifications WHERE company_id=$1`, [c.id]);
        console.log(`${c.name.padEnd(28)} ${v[0]?.verdict}`);
      } catch (e) {
        console.log(`${c.name.padEnd(28)} ERROR ${String((e as Error).message).slice(0, 120)}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
})();
