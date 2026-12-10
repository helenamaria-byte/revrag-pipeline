/**
 * Pass/fail rule against the MAU bar. Pure function so it can be tested and explained.
 * Rank is complementary: it raises confidence, it never qualifies a company on its own.
 *
 * Evidence classes (what the verdict rests on):
 *  - reported_activity: a sourced MAU / DAU / MTU figure (company-wide, or a product figure used as a lower bound)
 *  - proxy_lead: only the Play install count (unvalidated 10:1 installs-to-MAU assumption), NOT a reported-MAU pass
 *  - needs_review | below_bar | no_data
 */
export type Confidence = "high" | "medium" | "low";
export type Verdict = "pass" | "fail_below_bar" | "fail_no_data" | "needs_review";
export type EvidenceClass = "reported_activity" | "proxy_lead" | "needs_review" | "below_bar" | "no_data";

export type EstimateIn = {
  id: number;
  metric: string; // MAU | DAU | MTU | users | customers | installs | product_MAU | product_DAU | ...
  value_numeric: number | null;
  proxy_type: string;
  confidence: Confidence;
  as_of: string | null;
  method_note?: string | null; // "Covers only: <product>." marks a product-scope figure
  source_url?: string | null;
};

export type StoreIn = {
  play_min_installs: number | null;
  play_band: string | null;
  ios_ratings: number | null;
  best_rank: number | null; // best rank across the 4 India Finance charts
};

export type StickinessPair = {
  dau: number;
  mau: number;
  dau_as_of: string | null;
  mau_as_of: string | null;
  dau_source: string | null;
  mau_source: string | null;
  dau_estimate_id: number;
  mau_estimate_id: number;
  scope: string; // "company" or the product name
};

export type Decision = {
  verdict: Verdict;
  evidence_class: EvidenceClass;
  evidence_scope: string | null; // product name when the deciding figure covers one product (lower bound)
  reason: string;
  confidence: Confidence | null;
  best_estimate_id: number | null;
  stickiness: number | null;
  stickiness_pair: StickinessPair | null;
};

const CONF_ORDER: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };
const bump = (c: Confidence): Confidence => (c === "low" ? "medium" : "high");

/** Latest 4-digit year in labels like "2025-09", "FY 2025-26" (→ 2026), "Dec'23" (→ 2023), "FY22" (→ 2022). 0 if unknown. */
export function yearOf(asOf: string | null | undefined): number {
  if (!asOf) return 0;
  const s = String(asOf);
  const ys = (s.match(/20\d\d/g) ?? []).map(Number);
  const fy = s.match(/(20\d\d)\s*[-–/]\s*(\d\d)\b/);
  if (fy) ys.push(Number(fy[1].slice(0, 2) + fy[2]));
  const short = s.match(/'(\d\d)\b/);
  if (short) ys.push(2000 + Number(short[1]));
  const fyShort = s.match(/\bFY\s?(\d\d)\b/i);
  if (fyShort) ys.push(2000 + Number(fyShort[1]));
  return ys.length ? Math.max(...ys) : 0;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Sub-year period of a label: "m6" for 2025-06 / June 2025, "q1" for Q1 FY26, "h1" for H1; null if the label is a whole year. */
export function periodOf(asOf: string | null | undefined): string | null {
  if (!asOf) return null;
  const s = String(asOf).toLowerCase();
  const q = s.match(/\bq([1-4])\b/);
  if (q) return `q${q[1]}`;
  const h = s.match(/\bh([12])\b/);
  if (h) return `h${h[1]}`;
  const ym = s.match(/20\d\d[-/](\d\d)\b/);
  if (ym && !/fy/.test(s)) return `m${Number(ym[1])}`;
  const mon = MONTHS.findIndex((m) => new RegExp(`\\b${m}[a-z]*\\b`).test(s));
  if (mon >= 0) return `m${mon + 1}`;
  return null;
}

export function fmt(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + "K";
  return String(n);
}

/** A figure is fresh when its as_of year is this year or last year (≈ the last 18 months). Unknown dates are not fresh. */
export function isFresh(asOf: string | null | undefined, now = new Date()): boolean {
  const y = yearOf(asOf);
  return y > 0 && y >= now.getFullYear() - 1;
}

/** Product name from a method_note like "Covers only: Bajaj Pay. Source says…"; null for company-wide figures. */
export function productScope(note: string | null | undefined): string | null {
  const m = String(note ?? "").match(/Covers only:\s*([^.]+?)\s*(?:\.\s|\.$|$)/);
  return m ? m[1].trim() : null;
}

const MTU_RE = /monthly\s+transacting\s+users?|\bMTUs?\b/i;

type Activity = {
  e: EstimateIn;
  kind: "MAU" | "DAU" | "MTU";
  value: number;
  scope: string | null; // null = company-wide
  year: number;
  period: string | null;
  fresh: boolean;
};

/** Reported activity figures (MAU, DAU, MTU), company-wide or product scope. Registered users / customers are excluded. */
export function activityFigures(estimates: EstimateIn[], now = new Date()): Activity[] {
  const out: Activity[] = [];
  for (const e of estimates) {
    if (e.value_numeric == null || !(Number(e.value_numeric) > 0)) continue;
    const product = e.metric.startsWith("product_");
    const base = product ? e.metric.slice("product_".length) : e.metric;
    let kind: Activity["kind"] | null = null;
    if (base === "MAU" || base === "DAU" || base === "MTU") kind = base;
    else if (base === "users" && MTU_RE.test(e.method_note ?? "")) kind = "MTU"; // e.g. Paytm "monthly transacting users"
    if (!kind) continue;
    out.push({
      e,
      kind,
      value: Number(e.value_numeric),
      scope: product ? productScope(e.method_note) ?? "one product/channel" : null,
      year: yearOf(e.as_of),
      period: periodOf(e.as_of),
      fresh: isFresh(e.as_of, now),
    });
  }
  return out;
}

/** DAU/MAU only from a matched pair: same scope and same period (same year and, when both have one, same month/quarter). */
export function matchedStickiness(acts: Activity[]): StickinessPair | null {
  const daus = acts.filter((a) => a.kind === "DAU");
  const maus = acts.filter((a) => a.kind === "MAU");
  let best: StickinessPair | null = null;
  let bestYear = -1;
  for (const d of daus)
    for (const m of maus) {
      if ((d.scope ?? "") !== (m.scope ?? "")) continue;
      if (d.year === 0 || d.year !== m.year) continue;
      if (d.period && m.period && d.period !== m.period) continue;
      if ((d.period == null) !== (m.period == null)) continue; // one is a full-year figure, the other a month: not the same period
      if (d.value > m.value) continue; // inconsistent pair
      if (d.year > bestYear) {
        bestYear = d.year;
        best = {
          dau: d.value, mau: m.value, dau_as_of: d.e.as_of, mau_as_of: m.e.as_of,
          dau_source: d.e.source_url ?? null, mau_source: m.e.source_url ?? null,
          dau_estimate_id: d.e.id, mau_estimate_id: m.e.id, scope: d.scope ?? "company",
        };
      }
    }
  return best;
}

const src = (e: EstimateIn) => e.proxy_type.replace(/_/g, " ");
function describe(a: Activity): string {
  if (a.kind === "MTU") return `${fmt(a.value)} monthly transacting users (MTU, a subset of MAU; ${src(a.e)}, as of ${a.e.as_of ?? "n/a"})`;
  return `${fmt(a.value)} ${a.kind} (${src(a.e)}, as of ${a.e.as_of ?? "n/a"})`;
}

export function decide(bar: number, estimates: EstimateIn[], s: StoreIn, rankTopN = 100, now = new Date()): Decision {
  const inTop = s.best_rank != null && s.best_rank <= rankTopN;
  const rankNote = inTop ? ` Also ranked #${s.best_rank} in an India Finance chart (raises confidence).` : "";
  const installsBig = s.play_min_installs != null && s.play_min_installs >= bar;

  const acts = activityFigures(estimates, now);
  const pair = matchedStickiness(acts);
  const stickiness = pair ? pair.dau / pair.mau : null;
  const common = { stickiness, stickiness_pair: pair };

  // Most recent first; within the same year company-wide before product, then confidence, then the larger number.
  const byRecency = (a: Activity, b: Activity) =>
    b.year - a.year ||
    (a.scope == null ? 0 : 1) - (b.scope == null ? 0 : 1) ||
    CONF_ORDER[b.e.confidence] - CONF_ORDER[a.e.confidence] ||
    b.value - a.value;
  const company = acts.filter((a) => a.scope == null).sort(byRecency);
  const staleCompany = company.filter((a) => !a.fresh);
  const staleNote = (chosen: Activity) => {
    if (chosen.scope == null) return ""; // only worth saying when a product figure is preferred over an older company-wide one
    const older = staleCompany.find((a) => a !== chosen && a.year < chosen.year);
    return older ? ` An older company-wide ${fmt(older.value)} ${older.kind} figure (${src(older.e)}) is stale (as of ${older.e.as_of ?? "unknown date"}) and was not used.` : "";
  };

  // 1. Fresh reported activity ≥ bar. A product's actives are a subset of the company's, so a fresh product
  //    figure ≥ bar proves the company is ≥ bar too (lower bound). DAU ≥ bar and MTU ≥ bar also imply MAU ≥ bar.
  //    Company-wide figures are preferred over product ones.
  const freshPass = acts
    .filter((a) => a.fresh && a.value >= bar)
    .sort((a, b) => (a.scope == null ? 0 : 1) - (b.scope == null ? 0 : 1) || byRecency(a, b));
  if (freshPass[0]) {
    const a = freshPass[0];
    const conf = inTop ? bump(a.e.confidence) : a.e.confidence;
    const implied = a.kind === "DAU" ? " MAU is at least DAU, so it" : a.kind === "MTU" ? " MAU is at least MTU, so it" : " It";
    const reason = a.scope
      ? `Reported ${a.kind === "MTU" ? "monthly transacting users (MTU, a subset of MAU)" : a.kind} for ${a.scope} (lower bound for the company): ${fmt(a.value)} (${src(a.e)}, as of ${a.e.as_of ?? "n/a"}).${implied} clears the ${fmt(bar)} bar.`
      : `${describe(a)}.${implied} clears the ${fmt(bar)} bar.`;
    return {
      verdict: "pass", evidence_class: "reported_activity", evidence_scope: a.scope,
      reason: reason + staleNote(a) + rankNote, confidence: conf, best_estimate_id: a.e.id, ...common,
    };
  }

  // 2. Company-wide MAU below the bar (product figures below the bar are ignored: they never fail a company).
  const mau = company.filter((a) => a.kind === "MAU");
  const freshMauLow = mau.find((a) => a.fresh);
  if (freshMauLow) {
    const a = freshMauLow;
    if (installsBig)
      return {
        verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
        reason: `Reported ${describe(a)} is below the ${fmt(bar)} bar, but Play Store shows ${s.play_band} installs: check whether it covers the whole company.${rankNote}`,
        confidence: "low", best_estimate_id: a.e.id, ...common,
      };
    return {
      verdict: "fail_below_bar", evidence_class: "below_bar", evidence_scope: null,
      reason: `${describe(a)} is below the ${fmt(bar)} bar.`,
      confidence: a.e.confidence, best_estimate_id: a.e.id, ...common,
    };
  }

  // 3. Only stale reported company-wide activity. ≥ bar with a large install base: reported_activity at low confidence.
  const staleHigh = staleCompany.find((a) => a.value >= bar);
  if (staleHigh) {
    const a = staleHigh;
    const when = a.e.as_of ?? "an unknown date";
    if (installsBig)
      return {
        verdict: "pass", evidence_class: "reported_activity", evidence_scope: null,
        reason: `${describe(a)} clears the ${fmt(bar)} bar, but the figure is stale (as of ${when}); Play Store shows ${s.play_band} installs today.${rankNote}`,
        confidence: "low", best_estimate_id: a.e.id, ...common,
      };
    return {
      verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
      reason: `${describe(a)} would clear the ${fmt(bar)} bar, but the figure is stale (as of ${when}) and no current install base supports it.${rankNote}`,
      confidence: "low", best_estimate_id: a.e.id, ...common,
    };
  }
  const staleMauLow = mau.find((a) => !a.fresh);
  if (staleMauLow) {
    const a = staleMauLow;
    return {
      verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
      reason: `Reported ${describe(a)} is below the ${fmt(bar)} bar, but the figure is stale (as of ${a.e.as_of ?? "unknown date"})${installsBig ? ` and Play Store shows ${s.play_band} installs` : ""}: check whether it covers the whole company today.${rankNote}`,
      confidence: "low", best_estimate_id: a.e.id, ...common,
    };
  }

  // 4. Store proxies. Install band is cumulative downloads, so we need ~10x the bar to call it a lead.
  const installs = s.play_min_installs;
  const iosStrong = (s.ios_ratings ?? 0) >= 50_000;
  const usersEst = estimates
    .filter((e) => (e.metric === "users" || e.metric === "customers") && e.value_numeric != null)
    .sort((a, b) => Number(b.value_numeric) - Number(a.value_numeric))[0];
  const usersSupport = usersEst && Number(usersEst.value_numeric) >= bar * 5;
  const installEst = estimates.find((e) => e.proxy_type === "install_band");

  if (installs != null) {
    if (installs >= bar * 10) {
      let conf: Confidence = "low";
      if (inTop || iosStrong || usersSupport) conf = "medium";
      return {
        verdict: "pass", evidence_class: "proxy_lead", evidence_scope: null,
        reason:
          `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows ${s.play_band} installs` +
          (s.ios_ratings ? ` and ${fmt(s.ios_ratings)} App Store ratings` : "") +
          (usersSupport ? `; ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric} (not monthly actives)` : "") +
          `. ≥ ${fmt(bar)} MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass.${rankNote}`,
        confidence: conf, best_estimate_id: installEst?.id ?? null, ...common,
      };
    }
    if (installs >= bar && usersSupport) {
      // Registered users / customers are not app users (a bank's customers include branch-only ones;
      // an insurer's "customers" are policies), so they can never qualify a company on their own.
      return {
        verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
        reason: `Play Store shows only ${s.play_band} installs. ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric} is not the same as monthly app users, so this needs a reported MAU or a human check.${rankNote}`,
        confidence: "low", best_estimate_id: usersEst!.id, ...common,
      };
    }
    if (installs >= bar) {
      return {
        verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
        reason: `Play Store shows ${s.play_band} installs: enough downloads, but too few to infer ${fmt(bar)} monthly actives without a reported figure.${rankNote}`,
        confidence: "low", best_estimate_id: installEst?.id ?? null, ...common,
      };
    }
    return {
      verdict: "fail_below_bar", evidence_class: "below_bar", evidence_scope: null,
      reason: `Play Store shows only ${s.play_band} installs, below the ${fmt(bar)} MAU bar even if every install were active.`,
      confidence: "medium", best_estimate_id: installEst?.id ?? null, ...common,
    };
  }

  if (s.ios_ratings != null && s.ios_ratings > 0) {
    return {
      verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
      reason: `Only an App Store app was found (${fmt(s.ios_ratings)} ratings). iOS does not publish install counts, so scale cannot be judged without a reported figure.${rankNote}`,
      confidence: "low", best_estimate_id: estimates.find((e) => e.proxy_type === "ratings_volume")?.id ?? null, ...common,
    };
  }

  if (usersSupport) {
    return {
      verdict: "needs_review", evidence_class: "needs_review", evidence_scope: null,
      reason: `No app-store install data or MAU found; ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric} suggests scale, but registered users are not monthly actives.`,
      confidence: "low", best_estimate_id: usersEst!.id, ...common,
    };
  }

  return {
    verdict: "fail_no_data", evidence_class: "no_data", evidence_scope: null,
    reason: "No public data found: no matched store app with usable figures and no sourced MAU/DAU/user figure.",
    confidence: null, best_estimate_id: null, ...common,
  };
}

const CLASS_ORDER: Record<EvidenceClass, number> = { reported_activity: 0, proxy_lead: 1, needs_review: 2, below_bar: 3, no_data: 4 };
const VERDICT_FALLBACK: Record<string, number> = { pass: 1, needs_review: 2, fail_below_bar: 3, fail_no_data: 4 };

/**
 * Sort key for like-for-like scale sorting: [group, value]. Sort by group ascending, then value descending.
 * group: reported_activity 0 < proxy_lead 1 < needs_review 2 < below_bar 3 < no_data 4.
 * value: the deciding figure (reported MAU/DAU/MTU for reported_activity, installs for proxy_lead), 0 if unknown.
 * Rows without evidence_class (decided before the audit fix) fall back on verdict, with an unknown pass treated as a proxy lead.
 */
export function scaleRank(row: { evidence_class?: string | null; verdict?: string | null; value?: number | string | null }): [number, number] {
  const g = row.evidence_class && row.evidence_class in CLASS_ORDER
    ? CLASS_ORDER[row.evidence_class as EvidenceClass]
    : VERDICT_FALLBACK[row.verdict ?? ""] ?? 4;
  const v = row.value == null ? 0 : Number(row.value) || 0;
  return [g, v];
}

/** Comparator built on scaleRank: groups in order, larger value first within a group. */
export function compareScale(a: Parameters<typeof scaleRank>[0], b: Parameters<typeof scaleRank>[0]): number {
  const [ga, va] = scaleRank(a);
  const [gb, vb] = scaleRank(b);
  return ga - gb || vb - va;
}
