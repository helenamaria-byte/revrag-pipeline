import { q } from "./db";
import { extractJson, generate, hasGemini } from "./gemini";
import { CHARTS, chartUrl, developerMatches, getCharts } from "./stores";
import { SEGMENTS } from "./constants";

const MAX_NEW_PER_CALL = 25;
const REJECTED_KEY = "discover_rejected";

type Candidate = {
  developer: string;
  key: string;
  bestRank: number;
  store: string;
  chart: string;
  chartLabel: string;
  apps: string[];
};

function normDev(s: string) {
  return (s || "").toLowerCase().replace(/\s+/g, " ").trim();
}

export type DiscoverResult =
  | { added: { id: number; name: string; segment: string }[]; skipped: number; rejected?: number }
  | { error: string };

/**
 * Find BFSI developers on the India Finance store charts that are not tracked yet and add them as
 * companies (origin 'discovered'). The chart page is the source URL; only the segment is classified
 * by Gemini, and anything Gemini marks not_bfsi is dropped and remembered so it is not re-asked.
 */
export async function discoverFromCharts(): Promise<DiscoverResult> {
  if (!hasGemini()) return { error: "Gemini not configured" };

  const charts = await getCharts();
  const groups = new Map<string, Candidate>();
  for (const c of CHARTS) {
    const entries = charts[`${c.store}:${c.chart}`] ?? [];
    for (const e of entries) {
      const key = normDev(e.developer);
      if (!key) continue;
      const g = groups.get(key);
      if (!g) {
        groups.set(key, {
          developer: e.developer.trim(),
          key,
          bestRank: e.rank,
          store: c.store,
          chart: c.chart,
          chartLabel: c.label,
          apps: [e.title],
        });
      } else {
        if (e.rank < g.bestRank) {
          g.bestRank = e.rank;
          g.store = c.store;
          g.chart = c.chart;
          g.chartLabel = c.label;
        }
        if (g.apps.length < 3 && !g.apps.includes(e.title)) g.apps.push(e.title);
      }
    }
  }
  if (!groups.size) return { error: "Store charts are unavailable right now" };

  const companies = await q<{ name: string; aliases: string[] }>(`SELECT name, aliases FROM companies`);
  const rejectedRow = await q<{ value: string[] }>(`SELECT value FROM settings WHERE key=$1`, [REJECTED_KEY]);
  const rejected = new Set<string>(Array.isArray(rejectedRow[0]?.value) ? rejectedRow[0].value : []);

  let skipped = 0;
  const fresh: Candidate[] = [];
  for (const g of groups.values()) {
    if (rejected.has(g.key)) {
      skipped++;
      continue;
    }
    const known = companies.some((c) => developerMatches(g.developer, [c.name, ...(c.aliases ?? [])]));
    if (known) {
      skipped++;
      continue;
    }
    fresh.push(g);
  }
  fresh.sort((a, b) => a.bestRank - b.bestRank);
  const batch = fresh.slice(0, MAX_NEW_PER_CALL);
  if (!batch.length) return { added: [], skipped };

  const segmentKeys = SEGMENTS.map((s) => s.key) as string[];
  const prompt = `You classify app developers from the India Finance app-store charts.
For each developer below decide whether it is a company offering banking, financial services or insurance (BFSI) to consumers in India, and if so its segment.
Allowed segments: ${SEGMENTS.map((s) => `"${s.key}" (${s.label})`).join(", ")}.
Use "not_bfsi" for anything else: government utilities, calculators, generic tools, news, global tech companies whose main business is not financial services, crypto-only exchanges, games, or if you are unsure.
company_name: the company's commonly known name, derived from the developer name (drop suffixes like "Pvt Ltd" only if the remaining name is still unambiguous). Do not invent a company that is not the developer.
Return ONLY JSON: {"items":[{"developer":"<exact developer string as given>","company_name":"...","segment":"<segment key or not_bfsi>"}]}

Developers:
${batch.map((b, i) => `${i + 1}. developer: ${JSON.stringify(b.developer)}; apps: ${JSON.stringify(b.apps)}`).join("\n")}`;

  let parsed: { items?: { developer?: string; company_name?: string; segment?: string }[] } | null = null;
  try {
    parsed = extractJson(await generate(prompt));
  } catch (e) {
    return { error: `Gemini classification failed: ${(e as Error)?.message ?? "unknown error"}` };
  }
  if (!parsed?.items || !Array.isArray(parsed.items)) return { error: "Gemini returned no usable classification" };

  const byKey = new Map(batch.map((b) => [b.key, b]));
  const added: { id: number; name: string; segment: string }[] = [];
  const newlyRejected: string[] = [];
  const handled = new Set<string>();

  for (const it of parsed.items) {
    const cand = byKey.get(normDev(it.developer ?? ""));
    if (!cand || handled.has(cand.key)) continue;
    handled.add(cand.key);
    const seg = (it.segment ?? "").trim();
    if (!segmentKeys.includes(seg)) {
      newlyRejected.push(cand.key);
      skipped++;
      continue;
    }
    const name = (it.company_name ?? "").trim() || cand.developer;
    const description = `Discovered on ${cand.chartLabel} (best rank #${cand.bestRank}); apps: ${cand.apps.join(", ")}`;
    const rows = await q<{ id: number; name: string; segment: string }>(
      `INSERT INTO companies(name, aliases, segment, description, source_url, origin)
       VALUES ($1, $2, $3, $4, $5, 'discovered')
       ON CONFLICT (name) DO NOTHING RETURNING id, name, segment`,
      [name, [cand.developer], seg, description, chartUrl(cand.store, cand.chart)],
    );
    if (rows[0]) added.push(rows[0]);
    else skipped++;
  }

  if (newlyRejected.length) {
    const all = Array.from(new Set([...rejected, ...newlyRejected]));
    await q(
      `INSERT INTO settings(key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
      [REJECTED_KEY, JSON.stringify(all)],
    );
  }

  return { added, skipped, rejected: newlyRejected.length };
}
