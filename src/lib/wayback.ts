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
