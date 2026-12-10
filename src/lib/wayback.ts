/**
 * Historical Play Store install bands from the Internet Archive (no key needed).
 * One archived snapshot per year; the archived page URL is the source.
 */
export type WaybackPoint = { year: number; installs_band: string; min_installs: number; source_url: string };

function bandToNumber(band: string): number {
  const m = band.replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(n * mult);
}

async function timedFetch(url: string, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function parseInstalls(html: string): string | null {
  const patterns = [
    />\s*([\d.,]+\s*[KMB]?\+)\s*<\/div>\s*<div[^>]*>\s*Downloads/i,
    /Installs<\/div>\s*<span[^>]*>\s*<div[^>]*>\s*<span[^>]*>\s*([\d,]+\+)/i,
    /"numDownloads"\s*:\s*"([\d,]+\+)"/i,
    /([\d,]+\+)\s*<\/span>\s*<\/div>\s*<\/span>\s*<\/div>\s*<div[^>]*>\s*Current Version/i,
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m) return m[1].replace(/\s+/g, "");
  }
  return null;
}

export async function waybackInstallHistory(appId: string, years: number[]): Promise<WaybackPoint[]> {
  const out: WaybackPoint[] = [];
  const target = `play.google.com/store/apps/details?id=${appId}`;
  for (const year of years) {
    try {
      const cdx = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(target)}&output=json&from=${year}0101&to=${year}1231&filter=statuscode:200&limit=1`;
      const res = await timedFetch(cdx);
      const text = await res.text();
      if (!res.ok || !text.trim().startsWith("[")) break; // archive offline or rate-limiting: stop, don't retry each year
      const rows = JSON.parse(text) as string[][];
      if (!rows || rows.length < 2) continue;
      const [, ts, original] = [rows[1][0], rows[1][1], rows[1][2]];
      const snapUrl = `https://web.archive.org/web/${ts}/${original}`;
      const page = await timedFetch(`https://web.archive.org/web/${ts}id_/${original}`, 10000);
      const html = await page.text();
      const band = parseInstalls(html);
      if (band) out.push({ year, installs_band: band, min_installs: bandToNumber(band), source_url: snapUrl });
    } catch {
      // archive miss or timeout: skip this year, never fabricate
    }
  }
  return out;
}

/** A Play page capture from the Internet Archive with Google's precise cumulative install count. */
export type ArchivedInstalls = { captured_at: Date; max_installs: number; installs_band: string | null; source_url: string };

/** Google Play embeds `["100,000,000+",100000000,218107217` (label, floor, precise count) in the page data. */
export function parsePreciseInstalls(html: string): { band: string; precise: number } | null {
  const m = html.match(/\["(\d{1,3}(?:,\d{3})*\+)",\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  const floor = Number(m[2]);
  const precise = Number(m[3]);
  // sanity: precise count sits within the label's band (floor ≤ count < 10 × floor)
  if (!Number.isFinite(precise) || precise < floor || (floor > 0 && precise >= floor * 10)) return null;
  return { band: m[1], precise };
}

function tsToDate(ts: string): Date {
  return new Date(Date.UTC(+ts.slice(0, 4), +ts.slice(4, 6) - 1, +ts.slice(6, 8), +ts.slice(8, 10) || 0, +ts.slice(10, 12) || 0, +ts.slice(12, 14) || 0));
}
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

/**
 * Newest Internet Archive capture of the app's Play page, between minAgeDays and maxAgeDays old, that carries
 * the precise install count. Tries the newest few captures in that window. Returns null on any miss; never guesses.
 */
export async function archivedPreciseInstalls(appId: string, minAgeDays = 14, maxAgeDays = 120, now = new Date()): Promise<ArchivedInstalls | null> {
  const target = `play.google.com/store/apps/details?id=${appId}`;
  const from = new Date(now.getTime() - maxAgeDays * 864e5);
  const to = new Date(now.getTime() - minAgeDays * 864e5);
  try {
    const cdx = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(target)}&output=json&from=${ymd(from)}&to=${ymd(to)}&filter=statuscode:200&fl=timestamp,original&limit=-4`;
    const res = await timedFetch(cdx, 10000);
    const text = await res.text();
    if (!res.ok || !text.trim().startsWith("[")) return null;
    const rows = (JSON.parse(text) as string[][]).slice(1).reverse(); // newest first
    for (const [ts, original] of rows) {
      try {
        const page = await timedFetch(`https://web.archive.org/web/${ts}id_/${original}`, 12000);
        if (!page.ok) continue;
        const p = parsePreciseInstalls(await page.text());
        if (p) return { captured_at: tsToDate(ts), max_installs: p.precise, installs_band: p.band, source_url: `https://web.archive.org/web/${ts}/${original}` };
      } catch {
        // try the next capture
      }
    }
  } catch {
    // archive offline: no figure
  }
  return null;
}
