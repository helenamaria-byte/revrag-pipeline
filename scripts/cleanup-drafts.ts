// One-off: delete UNAPPROVED drafts for companies that are not verdict=pass (needs_review / fail_* / not run).
// Usage: npx tsx scripts/cleanup-drafts.ts
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { q } from "../src/lib/db";
import { recomputeReadiness } from "../src/lib/readiness";

(async () => {
  const rows = await q<{ id: number; company_id: number; name: string; verdict: string | null; subject: string }>(
    `DELETE FROM drafts d USING companies c
     WHERE c.id=d.company_id AND d.status='draft'
       AND NOT EXISTS (SELECT 1 FROM qualifications ql WHERE ql.company_id=d.company_id AND ql.verdict='pass')
     RETURNING d.id, d.company_id, c.name, (SELECT verdict FROM qualifications WHERE company_id=d.company_id) AS verdict, d.subject`,
  );
  for (const r of rows) console.log(`deleted draft #${r.id}  ${r.name} (company ${r.company_id}, verdict ${r.verdict ?? "not run"}): ${r.subject}`);
  console.log(`${rows.length} unapproved draft(s) deleted`);
  for (const id of new Set(rows.map((r) => r.company_id))) await recomputeReadiness(id);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
