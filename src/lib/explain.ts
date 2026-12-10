/**
 * Short, plain-English bullets explaining each confidence label in the app.
 * Pure functions (no DB, no network) so the UI can recompute them at read time from current data.
 * Rules mirror src/lib/pipeline.ts (stepStores, stepScale, stepGrowth, stepContacts), src/lib/crawl.ts
 * (article contacts) and decide() in src/lib/qualify.ts.
 */
import {
  ageWhy,
  baseConfidence,
  CORROBORATED_WHY,
  decide,
  isCorroborated,
  sourceStartWhy,
  yearOf,
  type Confidence,
  type EstimateIn,
  type StoreIn,
} from "./qualify";
import { metricOf } from "./growth";

export type { Confidence };

/** What each level means app-wide, for a legend or tooltip. */
export const CONFIDENCE_LEGEND: Record<Confidence, string[]> = {
  high: [
    "A recent figure the company published itself (investor deck, annual report)",
    "Or a recent press figure backed by live store data, or by a top-100 India Finance chart rank",
    "Store data (installs, ratings, rank) is measured directly, so the signal itself is high",
  ],
  medium: [
    "A recent press report the company didn't publish itself",
    "Install-based proxy leads reach medium only with a top chart rank, 50K+ iOS ratings or big user counts",
    "Contacts named in a cited source from roughly the last year or two",
  ],
  low: [
    "A proxy with nothing to back it up, or a figure older than last year (stale)",
    "Registered users or customers, which are not the same as monthly app users",
    "Partial or conflicting figures that need a human check",
  ],
};

const ESTIMATE_FIXED: Record<string, string[]> = {
  install_band: [
    "Google Play install count: measured directly by the store, so the figure itself is high",
    "It counts cumulative downloads, not monthly active users",
  ],
  review_velocity: [
    "Google Play review rate: measured from recent reviews, so it is high",
    "Shows how actively people use the app day to day; it is not a user count",
  ],
  ratings_volume: [
    "App Store ratings count: measured directly by the store, so it is high",
    "Signals an engaged iOS user base; Apple doesn't publish installs or users",
  ],
  chart_rank: [
    "India Finance chart rank: measured directly by the store, so it is high",
    "Rank raises confidence in a verdict but never qualifies a company by itself",
  ],
};

const METRIC_WORD: Record<string, string> = {
  MAU: "monthly active users",
  DAU: "daily active users",
  MTU: "monthly transacting users",
  users: "registered users",
  customers: "customers",
};

/** Bullets for one scale_estimates row. */
export function explainEstimate(e: {
  metric: string;
  proxy_type: string;
  confidence: string | null;
  as_of: string | null;
  method_note?: string | null;
  source_title?: string | null;
}): string[] {
  const fixed = ESTIMATE_FIXED[e.proxy_type];
  if (fixed) return [...fixed, e.as_of ? `Captured ${e.as_of}` : null].filter((x): x is string => !!x);

  const out: string[] = [];
  const sub = e.metric.startsWith("product_");
  const metric = sub ? e.metric.slice("product_".length) : e.metric;
  const start = isCorroborated(e.method_note) ? CORROBORATED_WHY : sourceStartWhy(e.proxy_type);
  out.push(start ?? `Source type "${e.proxy_type.replace(/_/g, " ")}" (no fixed rule), marked ${e.confidence ?? "unrated"}`);
  if (e.source_title) out.push(`Source: ${e.source_title.length > 90 ? e.source_title.slice(0, 87) + "..." : e.source_title}`);

  const age = ageWhy(e.as_of, e.proxy_type);
  if (age) out.push(age);
  else if (yearOf(e.as_of) > new Date().getFullYear() - 2 && baseConfidence(e.proxy_type)) out.push(`Dated ${yearOf(e.as_of)}: recent enough to keep its starting level`);

  if (sub) {
    const m = e.method_note?.match(/Covers only:\s*([^.]+)\./);
    const what = m && m[1] !== "one product/channel" ? ` (${m[1].trim().slice(0, 40)})` : "";
    out.push(`Covers only one product${what}, so it can't stand in for the whole company`);
  } else if (metric === "users" || metric === "customers") {
    out.push(`Counts ${METRIC_WORD[metric]}, not monthly app users, so it can't pass a company alone`);
  } else if (metric === "DAU") {
    out.push("Daily actives: MAU is always at least this, so it can stand in for MAU");
  }
  return out.slice(0, 5);
}

/** Bullets for one contacts row (search-found or crawled from a news article). */
export function explainContact(c: {
  confidence: string | null;
  source_date: string | null;
  source_type?: string | null;
  evidence?: string | null;
  linkedin_url?: string | null;
}): string[] {
  const out: string[] = [];
  const article = c.source_type === "article";
  out.push(
    article
      ? "Named in a news article about the company; name and title were checked in its text"
      : "Named with their title in a cited public source (leadership page, report or news)",
  );
  const y = yearOf(c.source_date);
  if (!y) out.push("Source has no date, so the title may be out of date: marked low");
  else if (c.confidence === "medium")
    out.push(`Source dated ${c.source_date}: recent, so medium`);
  else
    out.push(`Source dated ${c.source_date}: ${article ? "over 2 years old" : "older than last year"}, so low`);
  if (c.evidence) {
    const ev = c.evidence.length > 80 ? c.evidence.slice(0, 77) + "..." : c.evidence;
    out.push(`Quote: "${ev}"`);
  }
  if (c.linkedin_url) out.push("LinkedIn profile link came from the cited search results");
  out.push("Contacts never go above medium: titles change, so confirm before outreach");
  return out.slice(0, 5);
}

/** Bullets for one growth_points row. */
export function explainGrowth(p: {
  year: number;
  metric: string;
  confidence: string | null;
  is_projection: boolean;
  source_url?: string | null;
  method_note?: string | null;
}): string[] {
  if (p.is_projection)
    return [
      `${p.year} is a projection: growth rate applied to the series' latest sourced point, not sourced`,
      "Projections are always low: they assume past growth continues",
    ];
  if (p.metric === "installs_band") {
    const archived = /web\.archive\.org/i.test(p.source_url ?? "") || p.confidence === "low";
    return archived
      ? [
          `Install band read from an archived ${p.year} Google Play page (Wayback Machine)`,
          "Low: bands are coarse steps and the archive date may not match the year exactly",
          "Cumulative downloads, not active users",
        ]
      : [
          `Install band on today's live Google Play page`,
          "Medium: measured by the store, but bands are coarse steps",
          "Cumulative downloads, not active users",
        ];
  }
  const metric = metricOf(p);
  return [
    `${p.year} ${METRIC_WORD[metric] ?? metric} stated in a cited source (report or press)`,
    "Medium: sourced, but yearly history is pieced together from different sources",
    metric === "MAU"
      ? null
      : metric === "MTU"
        ? "Monthly transacting users: a subset of monthly actives, kept as its own series (never mixed with MAU)"
        : "Registered users or customers, not monthly active users",
  ].filter((x): x is string => !!x);
}

/** Recompute the verdict confidence and its bullets from current data (thin wrapper over decide()). */
export function explainVerdict(
  bar: number,
  estimates: EstimateIn[],
  store: StoreIn,
  rankTopN?: number,
): { confidence: Confidence | null; why: string[] } {
  const d = decide(bar, estimates, store, rankTopN);
  return { confidence: d.confidence, why: d.why };
}
