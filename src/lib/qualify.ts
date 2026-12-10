/**
 * Pass/fail rule against the MAU bar. Pure function so it can be tested and explained.
 * Rank is complementary: it raises confidence, it never qualifies a company on its own.
 */
export type Confidence = "high" | "medium" | "low";
export type Verdict = "pass" | "fail_below_bar" | "fail_no_data" | "needs_review";

export type EstimateIn = {
  id: number;
  metric: string; // MAU | DAU | users | customers | installs
  value_numeric: number | null;
  proxy_type: string;
  confidence: Confidence;
  as_of: string | null;
};

export type StoreIn = {
  play_min_installs: number | null;
  play_band: string | null;
  ios_ratings: number | null;
  best_rank: number | null; // best rank across the 4 India Finance charts
};

const CONF_ORDER: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };
const bump = (c: Confidence): Confidence => (c === "low" ? "medium" : "high");

/** Latest 4-digit year in labels like "2025-09", "FY 2025-26" (→ 2026), "Dec'23" (→ 2023). 0 if unknown. */
export function yearOf(asOf: string | null | undefined): number {
  if (!asOf) return 0;
  const s = String(asOf);
  const ys = (s.match(/20\d\d/g) ?? []).map(Number);
  const fy = s.match(/(20\d\d)\s*[-–/]\s*(\d\d)\b/);
  if (fy) ys.push(Number(fy[1].slice(0, 2) + fy[2]));
  const short = s.match(/'(\d\d)\b/);
  if (short) ys.push(2000 + Number(short[1]));
  return ys.length ? Math.max(...ys) : 0;
}

export function fmt(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + "K";
  return String(n);
}

export function decide(
  bar: number,
  estimates: EstimateIn[],
  s: StoreIn,
  rankTopN = 100,
): { verdict: Verdict; reason: string; confidence: Confidence | null; best_estimate_id: number | null; stickiness: number | null } {
  const inTop = s.best_rank != null && s.best_rank <= rankTopN;
  const rankNote = inTop ? ` Also ranked #${s.best_rank} in an India Finance chart (raises confidence).` : "";

  // 1. Directly reported MAU (company > analytics > press), best confidence first.
  // Most recent figure first; within the same year, higher confidence, then the larger (company-wide) number.
  const byRecency = (a: EstimateIn, b: EstimateIn) =>
    yearOf(b.as_of) - yearOf(a.as_of) ||
    CONF_ORDER[b.confidence] - CONF_ORDER[a.confidence] ||
    Number(b.value_numeric) - Number(a.value_numeric);
  const mau = estimates.filter((e) => e.metric === "MAU" && e.value_numeric != null).sort(byRecency);
  const dau = estimates.filter((e) => e.metric === "DAU" && e.value_numeric != null).sort(byRecency)[0];
  const installsBig = s.play_min_installs != null && s.play_min_installs >= bar;
  const stale = (e: EstimateIn) => yearOf(e.as_of) > 0 && yearOf(e.as_of) <= new Date().getFullYear() - 3;
  const stickiness = mau[0] && dau ? Number(dau.value_numeric) / Number(mau[0].value_numeric) : null;

  if (mau[0]) {
    const e = mau[0];
    const v = Number(e.value_numeric);
    const conf = inTop ? bump(e.confidence) : e.confidence;
    if (v >= bar)
      return {
        verdict: "pass",
        reason: `${fmt(v)} MAU (${e.proxy_type.replace("_", " ")}, as of ${e.as_of ?? "n/a"}) clears the ${fmt(bar)} bar.${rankNote}`,
        confidence: conf,
        best_estimate_id: e.id,
        stickiness,
      };
    // A small reported MAU next to a large install base usually means the figure is old or covers only part of the business.
    if (installsBig || stale(e)) {
      return {
        verdict: "needs_review",
        reason: `Reported ${fmt(v)} MAU (as of ${e.as_of ?? "n/a"}) is below the ${fmt(bar)} bar, but ${stale(e) ? "the figure is old" : `Play Store shows ${s.play_band} installs`}: check whether it covers the whole company.`,
        confidence: "low",
        best_estimate_id: e.id,
        stickiness,
      };
    }
    return {
      verdict: "fail_below_bar",
      reason: `${fmt(v)} MAU (${e.proxy_type.replace("_", " ")}, as of ${e.as_of ?? "n/a"}) is below the ${fmt(bar)} bar.`,
      confidence: e.confidence,
      best_estimate_id: e.id,
      stickiness,
    };
  }

  // 1b. DAU without MAU: monthly actives are always ≥ daily actives, so DAU ≥ bar implies MAU ≥ bar.
  if (dau && Number(dau.value_numeric) >= bar) {
    return {
      verdict: "pass",
      reason: `${fmt(Number(dau.value_numeric))} DAU (${dau.proxy_type.replace("_", " ")}, as of ${dau.as_of ?? "n/a"}); MAU is at least DAU, so it clears the ${fmt(bar)} bar.${rankNote}`,
      confidence: inTop ? bump(dau.confidence) : dau.confidence,
      best_estimate_id: dau.id,
      stickiness,
    };
  }

  // 2. Store proxies. Install band is cumulative downloads, so we need ~10x the bar to call it likely.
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
        verdict: "pass",
        reason:
          `No directly reported MAU found. Play Store shows ${s.play_band} installs` +
          (s.ios_ratings ? ` and ${fmt(s.ios_ratings)} App Store ratings` : "") +
          (usersSupport ? `; ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric}` : "") +
          `, so ≥ ${fmt(bar)} MAU is likely (proxy, not a measured figure).${rankNote}`,
        confidence: conf,
        best_estimate_id: installEst?.id ?? null,
        stickiness,
      };
    }
    if (installs >= bar && usersSupport) {
      // Registered users / customers are not app users (a bank's customers include branch-only ones;
      // an insurer's "customers" are policies), so they can never qualify a company on their own.
      return {
        verdict: "needs_review",
        reason: `Play Store shows only ${s.play_band} installs. ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric} is not the same as monthly app users, so this needs a reported MAU or a human check.${rankNote}`,
        confidence: "low",
        best_estimate_id: usersEst!.id,
        stickiness,
      };
    }
    if (installs >= bar) {
      return {
        verdict: "needs_review",
        reason: `Play Store shows ${s.play_band} installs: enough downloads, but too few to infer ${fmt(bar)} monthly actives without a reported figure.${rankNote}`,
        confidence: "low",
        best_estimate_id: installEst?.id ?? null,
        stickiness,
      };
    }
    return {
      verdict: "fail_below_bar",
      reason: `Play Store shows only ${s.play_band} installs, below the ${fmt(bar)} MAU bar even if every install were active.`,
      confidence: "medium",
      best_estimate_id: installEst?.id ?? null,
      stickiness,
    };
  }

  if (s.ios_ratings != null && s.ios_ratings > 0) {
    return {
      verdict: "needs_review",
      reason: `Only an App Store app was found (${fmt(s.ios_ratings)} ratings). iOS does not publish install counts, so scale cannot be judged without a reported figure.${rankNote}`,
      confidence: "low",
      best_estimate_id: estimates.find((e) => e.proxy_type === "ratings_volume")?.id ?? null,
      stickiness,
    };
  }

  if (usersSupport) {
    return {
      verdict: "needs_review",
      reason: `No app-store install data or MAU found; ${fmt(Number(usersEst!.value_numeric))} reported ${usersEst!.metric} suggests scale, but registered users are not monthly actives.`,
      confidence: "low",
      best_estimate_id: usersEst!.id,
      stickiness,
    };
  }

  return {
    verdict: "fail_no_data",
    reason: "No public data found: no matched store app with usable figures and no sourced MAU/DAU/user figure.",
    confidence: null,
    best_estimate_id: null,
    stickiness,
  };
}
