// Add Play review feedback + article-sourced contacts to companies, then re-score.
// Usage: npm run enrich            (all companies)
//        npm run enrich -- 3 7     (only these company ids)
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { q } from "../src/lib/db";
import { getIcp } from "../src/lib/settings";
import { stepScore } from "../src/lib/pipeline";
import { computeFeedback } from "../src/lib/feedback";
import { contactsFromArticles } from "../src/lib/crawl";

(async () => {
  const icp = await getIcp();
  const ids = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const companies = await q<{ id: number; name: string; aliases: string[]; segment: string }>(
    `SELECT id, name, aliases, segment FROM companies ${ids.length ? "WHERE id = ANY($1)" : ""} ORDER BY id`,
    ids.length ? [ids] : [],
  );
  let i = 0;
  const worker = async () => {
    while (i < companies.length) {
      const c = companies[i++];
      let theme = "-";
      let added = "-";
      const errs: string[] = [];
      try {
        const fb = await computeFeedback(c.id);
        theme = fb?.top ? `${fb.top.theme} ${Math.round(fb.top.share * 100)}%` : fb ? "none (no RevRag theme)" : "no Play app";
      } catch (e) {
        errs.push(`feedback: ${String((e as Error).message).slice(0, 80)}`);
      }
      try {
        const r = await contactsFromArticles(c);
        added = `${r.added} (articles ${r.fetched}/${r.checked} fetched)`;
      } catch (e) {
        errs.push(`contacts: ${String((e as Error).message).slice(0, 80)}`);
      }
      try {
        const v = await q(`SELECT verdict FROM qualifications WHERE company_id=$1`, [c.id]);
        if (["pass", "needs_review"].includes(v[0]?.verdict)) await stepScore(c, icp);
      } catch (e) {
        errs.push(`score: ${String((e as Error).message).slice(0, 80)}`);
      }
      console.log(`${c.name.padEnd(28)} new contacts: ${added.padEnd(26)} top theme: ${theme}${errs.length ? "  ERR " + errs.join("; ") : ""}`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
})();
