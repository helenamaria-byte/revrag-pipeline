import { q } from "./db";
import { SEED_COMPANIES } from "./constants";

/**
 * Insert the seed companies (real names only; app IDs are resolved live later).
 * Existing companies are left untouched. Every seed company gets a pipeline row at stage 'new'
 * if it does not have one yet. Returns the number of companies newly inserted.
 */
export async function seedCompanies(): Promise<number> {
  let inserted = 0;
  for (const c of SEED_COMPANIES) {
    const rows = await q<{ id: number }>(
      `INSERT INTO companies (name, segment, aliases, origin)
       VALUES ($1, $2, $3, 'seed')
       ON CONFLICT (name) DO NOTHING
       RETURNING id`,
      [c.name, c.segment, c.aliases],
    );
    if (rows[0]) inserted++;
    await q(
      `INSERT INTO pipeline (company_id, stage)
       SELECT id, 'new' FROM companies WHERE name = $1
       ON CONFLICT (company_id) DO NOTHING`,
      [c.name],
    );
  }
  return inserted;
}
