import gplay from "google-play-scraper";
// eslint-disable-next-line @typescript-eslint/no-require-imports
import store from "app-store-scraper";
import { q } from "./db";

export type ChartEntry = { rank: number; id: string; title: string; developer: string };

function norm(s: string) {
  return (s || "")
    .toLowerCase()
    .replace(/\b(ltd|limited|pvt|private|the|inc|llp|co|company|india|technologies|technology|services|financial)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Does the store developer name belong to this company? */
export function developerMatches(developer: string, names: string[]): boolean {
  const d = norm(developer);
  if (!d) return false;
  return names.some((n) => {
    const nn = norm(n);
    if (!nn) return false;
    if (d.includes(nn) || nn.includes(d)) return true;
    const first = nn.split(" ")[0];
    return first.length >= 4 && d.split(" ").includes(first);
  });
}

function titleHasName(title: string, names: string[]) {
  const t = ` ${norm(title)} `;
  return names.some((n) => {
    const nn = norm(n);
    if (nn.length < 2) return false;
    // short names (LIC, SBI) must be whole words; longer ones may be glued (Kotak811)
    return t.includes(` ${nn} `) || (nn.length >= 5 && t.includes(nn));
  });
}

/**
 * Pick the company's app from store search results (relevance order). Accept when:
 *  - the developer matches the company AND the app title names it (strong), or
 *  - the title starts with the company/brand name (brand apps often ship under a different legal entity,
 *    e.g. Groww → Billionbrains Garage Ventures). Developer-only matches are rejected: they pick up
 *    sister companies (Edelweiss Alternatives) and look-alikes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pickApp(results: any[], names: string[], idKey: string) {
  for (const a of results) {
    const dev = developerMatches(a.developer, names);
    if (dev && titleHasName(a.title, names))
      return { id: String(a[idKey]), title: a.title, developer: a.developer, url: a.url, note: `Developer "${a.developer}" and app title both match the company` };
  }
  for (const a of results.slice(0, 3)) {
    const t = norm(a.title);
    if (names.some((n) => norm(n).length >= 4 && t.startsWith(norm(n))))
      return { id: String(a[idKey]), title: a.title, developer: a.developer, url: a.url, note: `App title matches the brand; published by "${a.developer}" (check the legal entity)` };
  }
  return null;
}

export async function findPlayApp(names: string[]) {
  for (const term of names.slice(0, 3)) {
    const res = await gplay.search({ term, country: "in", lang: "en", num: 8 });
    const hit = pickApp(res, names, "appId");
    if (hit) return hit;
  }
  return null;
}

export async function findIosApp(names: string[]) {
  for (const term of names.slice(0, 3)) {
    const res = await store.search({ term, country: "in", num: 8 });
    const hit = pickApp(res, names, "id");
    if (hit) return hit;
  }
  return null;
}

export async function playDetails(appId: string) {
  const a = await gplay.app({ appId, country: "in", lang: "en" });
  return {
    installs_band: a.installs ?? null,
    min_installs: a.minInstalls ?? null,
    // precise cumulative count embedded in the Play page (Google rounds it); unofficial field
    max_installs: a.maxInstalls ?? null,
    ratings_count: a.ratings ?? null,
    reviews_count: a.reviews ?? null,
    score: a.score ?? null,
    url: a.url,
    // developer's own website as listed on Play (used to fill companies.website)
    developer_website: (a as { developerWebsite?: string }).developerWebsite ?? null,
  };
}

/** Origin (scheme + host) of a URL, or null. e.g. https://www.hdfcbank.com/personal -> https://www.hdfcbank.com */
export function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    if (!/\./.test(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export async function iosDetails(id: string) {
  const a = await store.app({ id: Number(id), country: "in" });
  return {
    installs_band: null,
    min_installs: null,
    max_installs: null,
    ratings_count: a.reviews ?? null,
    reviews_count: null,
    score: a.score ?? null,
    url: a.url,
  };
}

async function fetchChart(storeName: "play" | "ios", chart: "top_free" | "top_grossing"): Promise<ChartEntry[]> {
  if (storeName === "play") {
    const list = await gplay.list({
      // enum values; the package typings declare these as types, not values
      category: "FINANCE" as never,
      collection: (chart === "top_free" ? "TOP_FREE" : "GROSSING") as never,
      country: "in",
      lang: "en",
      num: 200,
    });
    return list.map((a, i) => ({ rank: i + 1, id: a.appId, title: a.title, developer: a.developer }));
  }
  const feed = chart === "top_free" ? "topfreeapplications" : "topgrossingapplications";
  const res = await fetch(`https://itunes.apple.com/in/rss/${feed}/limit=200/genre=6015/json`);
  const j = await res.json();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (j.feed?.entry ?? []).map((e: any, i: number) => ({
    rank: i + 1,
    id: e.id.attributes["im:id"],
    title: e["im:name"].label,
    developer: e["im:artist"]?.label ?? "",
  }));
}

export const CHARTS = [
  { store: "play", chart: "top_free", label: "Play Store India · Finance · Top free" },
  { store: "play", chart: "top_grossing", label: "Play Store India · Finance · Top grossing" },
  { store: "ios", chart: "top_free", label: "App Store India · Finance · Top free" },
  { store: "ios", chart: "top_grossing", label: "App Store India · Finance · Top grossing" },
] as const;

/** Charts are cached once per day in Neon, so a run makes four chart calls, not hundreds. */
export async function getCharts(): Promise<Record<string, ChartEntry[]>> {
  const out: Record<string, ChartEntry[]> = {};
  for (const c of CHARTS) {
    const key = `${c.store}:${c.chart}`;
    const cached = await q<{ data: ChartEntry[] }>(
      `SELECT data FROM chart_cache WHERE store=$1 AND chart=$2 AND fetched_on=CURRENT_DATE`,
      [c.store, c.chart],
    );
    if (cached[0]) {
      out[key] = cached[0].data;
      continue;
    }
    try {
      const data = await fetchChart(c.store, c.chart);
      await q(
        `INSERT INTO chart_cache(store, chart, fetched_on, data) VALUES ($1,$2,CURRENT_DATE,$3)
         ON CONFLICT (store, chart, fetched_on) DO UPDATE SET data=EXCLUDED.data`,
        [c.store, c.chart, JSON.stringify(data)],
      );
      out[key] = data;
    } catch {
      out[key] = [];
    }
  }
  return out;
}

export function bestRank(charts: Record<string, ChartEntry[]>, storeName: string, id: string) {
  let best: { rank: number; chart: string } | null = null;
  for (const c of CHARTS) {
    if (c.store !== storeName) continue;
    const e = charts[`${c.store}:${c.chart}`]?.find((x) => x.id === id);
    if (e && (!best || e.rank < best.rank)) best = { rank: e.rank, chart: c.label };
  }
  return best;
}

export function chartUrl(storeName: string, chart: string) {
  if (storeName === "play")
    return "https://play.google.com/store/apps/category/FINANCE?hl=en_IN&gl=IN";
  return `https://itunes.apple.com/in/rss/${chart === "top_free" ? "topfreeapplications" : "topgrossingapplications"}/limit=200/genre=6015/json`;
}

/**
 * Engagement signal (DAU proxy): English-language Google Play reviews per day over the last 30 days,
 * from the newest 500 reviews. A relative signal of daily use, not a user count.
 */
export async function playReviewVelocity(appId: string) {
  const res = await gplay.reviews({ appId, sort: 2 as never, num: 500, country: "in", lang: "en" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const list: any[] = Array.isArray(res) ? res : (res as any).data ?? [];
  const now = Date.now();
  const dates = list.map((r) => new Date(r.date).getTime()).filter((t) => !Number.isNaN(t));
  if (!dates.length) return { per_day: 0, sample: 0, window_days: 30 };
  const within = dates.filter((t) => now - t < 30 * 864e5).length;
  const spanDays = (now - Math.min(...dates)) / 864e5;
  const windowDays = Math.min(30, Math.max(spanDays, 0.04));
  return { per_day: +(within / windowDays).toFixed(1), sample: within, window_days: +windowDays.toFixed(1) };
}
