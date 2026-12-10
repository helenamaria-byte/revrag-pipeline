/**
 * Modeled MAU / DAU for companies that do not report them. PURE: no database, no network.
 *
 * This is a model, never a reported figure. Each estimator turns one observed signal into MAU with a ratio
 * r = MAU / signal. The ratio is calibrated at read time on "anchor" companies that DO report a company-wide
 * MAU (confidence medium/high, dated within the last 3 years):
 *   - median ratio of anchors in the same segment if there are ≥3 of them,
 *   - else the median across all segments if there are ≥3,
 *   - else a documented conservative default (tables below).
 * The range for one method is the interquartile range of the anchor ratios (never narrower than ±25%),
 * or default ×0.6 – ×1.6 when uncalibrated. Methods are combined in log space: point = median of the method
 * points (= geometric mean for two), low/high = median of the method lows/highs.
 * A company never calibrates its own estimate (leave-one-out), so "both reported" cross-checks are honest.
 *
 * Stale reported figures: a reported company-wide MAU or DAU dated 3+ years before the current year
 * (year ≤ now − 3; the store signals are always live snapshots, so this is also "3+ years older than the
 * signals") does not drive the model. It is mentioned in why[] as context and the estimate is modeled from the
 * current signals (and any fresh reported figure) instead. Only when nothing current exists at all is the stale
 * figure still shown, at low confidence. Undated figures can't be judged and are used as before.
 *
 * Product lower bound: a fresh (this or last year), dated product-scope MAU (stored as product_MAU) counts only
 * active users of one product inside the company, so company MAU ≥ it. It is always mentioned in why[]; when its
 * confidence is medium/high, a MODELED company MAU (point and range) is raised to at least that value. It never
 * changes a reported company MAU and never becomes the company figure.
 *
 * Confidence is given separately for MAU and DAU (mau_confidence, dau_confidence; `confidence` = the MAU one):
 *   - a reported figure keeps its source's confidence;
 *   - a figure derived through stickiness is at most medium, and low when stickiness is an uncalibrated default;
 *   - a modeled MAU from signals more than 3× apart is low, full stop;
 *   - chart rank never raises a modeled confidence (it is mentioned as context only) and never sizes anything.
 */
import { fmt } from "./qualify";

export type Conf = "high" | "medium" | "low";
export type Method = "installs" | "downloads" | "reviews" | "registered_users" | "ios_ratings";
export const METHODS: Method[] = ["installs", "downloads", "reviews", "registered_users", "ios_ratings"];

export type ProxyInput = {
  company_id: number;
  segment: string;
  reported_mau: number | null;
  reported_mau_conf: Conf | null;
  reported_mau_year: number; // 0 if unknown
  reported_dau: number | null;
  reported_dau_conf: Conf | null;
  reported_dau_year?: number; // 0 / undefined if unknown
  registered_users: number | null; // max of company-wide users / customers
  play_installs: number | null; // precise cumulative Play installs (fallback: band floor)
  downloads_per_month: number | null; // measured from ≥7 days of Play snapshots
  review_per_day: number | null; // English Play reviews per day (sampled)
  ios_ratings: number | null;
  best_rank: number | null; // best India Finance chart rank: context only, never raises confidence or sizes anything
  product_mau?: number | null; // newest product-scope MAU (product_MAU): a lower bound, never the company figure
  product_mau_conf?: Conf | null;
  product_mau_year?: number; // 0 / undefined if unknown
  product_mau_label?: string | null; // product name, e.g. "Bajaj Pay"
};

export type Range = { value: number; low: number; high: number };

export type MethodEstimate = {
  method: Method;
  label: string;
  input: number;
  ratio: number; // effective MAU / input (iOS uplift included)
  mau: Range;
  anchors: number; // anchor companies the ratio was calibrated on (0 = default)
  basis: "segment" | "all_segments" | "default";
  note: string;
};

export type StickinessBasis = "company" | "segment" | "all_segments" | "default";

export type ModeledScale = {
  mau: Range | null;
  dau: Range | null;
  reported: { mau: boolean; dau: boolean };
  stickiness: { value: number; basis: StickinessBasis; anchors: number };
  methods: MethodEstimate[];
  /** MAU confidence (kept as `confidence` for compatibility; same value as mau_confidence). */
  confidence: Conf | null;
  mau_confidence: Conf | null;
  /** DAU confidence: low whenever DAU is derived with an uncalibrated default stickiness. */
  dau_confidence: Conf | null;
  why: string[];
  above_bar: boolean | null;
  /** Reported figures that were too old (3+ years) to drive the model; context only. */
  stale_reported?: { metric: "MAU" | "DAU"; value: number; year: number }[];
  /** A fresh product-scope MAU used as a lower bound (clamped = it raised the modeled MAU). */
  product_floor?: { value: number; year: number; label: string | null; clamped: boolean } | null;
};

type Anchor = { company_id: number; segment: string; year: number; ratio: number };

export type Calibration = {
  year: number; // "current" year used for freshness rules
  ratios: Record<Method, Anchor[]>; // MAU / signal for each anchor that has the signal
  stickiness: Anchor[]; // DAU / MAU for anchors reporting both
  anchors: { company_id: number; segment: string; year: number }[]; // all MAU anchors
};

// ---------------------------------------------------------------------------------------------
// Defaults, used only when fewer than 3 anchors exist even across all segments.
// ---------------------------------------------------------------------------------------------

/**
 * installs → MAU: share of cumulative Play installs that are active in a month. Cumulative installs count
 * re-installs, device changes and churned users, so the active share is well below 1.
 *   segment         ratio  rationale
 *   payments        0.30   UPI / bill-pay is habitual; high share of installs stay active
 *   bank            0.25   captive account holders use the app for balance / transfers
 *   broking_wealth  0.15   active traders are a minority of opened demat accounts
 *   neobank         0.15   many trial installs, moderate retention
 *   cards_bnpl      0.15   used around billing cycles
 *   amc             0.10   SIP investors rarely open the app
 *   nbfc_lending    0.08   episodic: apply, repay, leave
 *   marketplace     0.08   comparison / one-off purchase journeys
 *   microfinance    0.08   mostly offline borrowers
 *   insurance       0.05   annual renewal; the least frequent use
 *   (other)         0.10
 */
const INSTALLS_DEFAULT: Record<string, number> = {
  payments: 0.3, bank: 0.25, broking_wealth: 0.15, neobank: 0.15, cards_bnpl: 0.15, amc: 0.1,
  nbfc_lending: 0.08, marketplace: 0.08, microfinance: 0.08, insurance: 0.05,
};
const INSTALLS_FALLBACK = 0.1;

/**
 * downloads/month → MAU: a mature finance app adds roughly 2.5% of its cumulative install base per month,
 * so MAU / monthly downloads ≈ (installs active rate) / 0.025 = installs ratio × 40.
 *   payments 12 · bank 10 · broking_wealth / neobank / cards_bnpl 6 · amc 4 · nbfc_lending / marketplace /
 *   microfinance 3.2 · insurance 2 · (other) 4
 */
const DOWNLOADS_PER_INSTALL_RATIO = 40;

/**
 * reviews/day → MAU: one English Play review per day per ~30K monthly actives (flat; review propensity is
 * driven more by app UX prompts than by segment). The sample is English-only, so this is deliberately coarse.
 */
const REVIEWS_DEFAULT = 30_000;

/**
 * registered users / customers → MAU: reported users or customers include branch-only customers, dormant
 * sign-ups and (for insurers) policies, so only a fraction are monthly app users.
 *   payments 0.35 · broking_wealth 0.25 · neobank / cards_bnpl 0.25 · amc 0.15 · nbfc_lending 0.15 ·
 *   marketplace 0.15 · bank 0.10 · insurance 0.10 · microfinance 0.05 · (other) 0.30
 */
const USERS_DEFAULT: Record<string, number> = {
  payments: 0.35, broking_wealth: 0.25, neobank: 0.25, cards_bnpl: 0.25, amc: 0.15, nbfc_lending: 0.15,
  marketplace: 0.15, bank: 0.1, insurance: 0.1, microfinance: 0.05,
};
const USERS_FALLBACK = 0.3;

/**
 * iOS ratings → MAU: iPhones are ~5% of Indian smartphones and a few percent of iOS users ever leave a
 * rating, so MAU ≈ 150 × iOS ratings (flat). The weakest default; it mostly matters once calibrated.
 */
const IOS_DEFAULT = 150;

/**
 * iOS uplift for Android-only signals (installs, downloads, reviews): ×1.05, because iOS is ~4–6% of Indian
 * finance app users. Applied ONLY to default ratios: calibrated ratios are (all-platform MAU) / (Android signal)
 * and already contain the iOS share.
 */
export const IOS_UPLIFT = 1.05;

/**
 * Stickiness (DAU / MAU) defaults by segment.
 *   payments 0.35 (daily UPI) · broking_wealth 0.25 (trading days) · bank 0.15 · neobank 0.15 · cards_bnpl 0.12 ·
 *   amc / nbfc_lending / marketplace / microfinance 0.08 · insurance 0.05 · (other) 0.12
 */
const STICKINESS_DEFAULT: Record<string, number> = {
  payments: 0.35, broking_wealth: 0.25, bank: 0.15, neobank: 0.15, cards_bnpl: 0.12, amc: 0.08,
  nbfc_lending: 0.08, marketplace: 0.08, microfinance: 0.08, insurance: 0.05,
};
const STICKINESS_FALLBACK = 0.12;

/** Sanity bounds on anchor ratios: outside these the reported MAU and the signal almost surely describe different things. */
const RATIO_BOUNDS: Partial<Record<Method, [number, number]>> = {
  installs: [0.005, 2], // MAU > 2× Android installs: web-only users or a mismatched app
  registered_users: [0.005, 1.5], // MAU cannot meaningfully exceed registered users
};

const MIN_ANCHORS = 3;
const DEFAULT_LOW = 0.6;
const DEFAULT_HIGH = 1.6;
const MIN_HALF_WIDTH = 1.25; // ranges are never narrower than value/1.25 – value×1.25

export function defaultRatio(method: Method, segment: string): number {
  switch (method) {
    case "installs":
      return INSTALLS_DEFAULT[segment] ?? INSTALLS_FALLBACK;
    case "downloads":
      return (INSTALLS_DEFAULT[segment] ?? INSTALLS_FALLBACK) * DOWNLOADS_PER_INSTALL_RATIO;
    case "reviews":
      return REVIEWS_DEFAULT;
    case "registered_users":
      return USERS_DEFAULT[segment] ?? USERS_FALLBACK;
    case "ios_ratings":
      return IOS_DEFAULT;
  }
}
export function defaultStickiness(segment: string): number {
  return STICKINESS_DEFAULT[segment] ?? STICKINESS_FALLBACK;
}

const ANDROID_ONLY: Record<Method, boolean> = {
  installs: true, downloads: true, reviews: true, registered_users: false, ios_ratings: false,
};

const METHOD_INFO: Record<Method, { label: string; unit: string; describe: string }> = {
  installs: {
    label: "Play installs",
    unit: "cumulative Play installs",
    describe: "Google Play's cumulative install count × the share of installs active in a month (MAU / installs of reporting companies).",
  },
  downloads: {
    label: "Android downloads / month",
    unit: "Android downloads a month",
    describe: "New Play downloads per month (measured from daily install snapshots) × MAU per monthly download of reporting companies.",
  },
  reviews: {
    label: "Review velocity",
    unit: "English Play reviews a day",
    describe: "English Play reviews per day (sampled) × MAU per daily review of reporting companies; a proxy for how many people use the app.",
  },
  registered_users: {
    label: "Registered users / customers",
    unit: "reported users / customers",
    describe: "Company-wide reported users or customers × the share that are monthly app users at reporting companies. Users ≠ app users.",
  },
  ios_ratings: {
    label: "App Store ratings",
    unit: "App Store ratings",
    describe: "Total App Store ratings × MAU per iOS rating of reporting companies; covers iPhone users, a small slice of India.",
  },
};

/** Plain-English one-liner for UI tooltips. */
export function describeMethod(method: Method): string {
  return METHOD_INFO[method].describe;
}
export function methodLabel(method: Method): string {
  return METHOD_INFO[method].label;
}

const SEGMENT_LABEL: Record<string, string> = {
  bank: "bank", nbfc_lending: "NBFC / lending", insurance: "insurance", broking_wealth: "broking / wealth", amc: "AMC",
  payments: "payments", cards_bnpl: "cards / BNPL", neobank: "neobank", microfinance: "microfinance", marketplace: "marketplace",
};
const segLabel = (s: string) => SEGMENT_LABEL[s] ?? s;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const CONF_N: Record<Conf, number> = { low: 1, medium: 2, high: 3 };
const minConf = (a: Conf, b: Conf): Conf => (CONF_N[a] <= CONF_N[b] ? a : b);
const pos = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n > 0;

/** Linear-interpolated quantile of an ascending array. */
function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
/** Median and IQR computed in log space (ratios are multiplicative). */
function logStats(values: number[]): Range {
  const logs = values.map(Math.log).sort((a, b) => a - b);
  return { value: Math.exp(quantile(logs, 0.5)), low: Math.exp(quantile(logs, 0.25)), high: Math.exp(quantile(logs, 0.75)) };
}
function logMedian(values: number[]): number {
  return logStats(values).value;
}
function widen(r: Range): Range {
  return {
    value: r.value,
    low: Math.min(r.low, r.value / MIN_HALF_WIDTH),
    high: Math.max(r.high, r.value * MIN_HALF_WIDTH),
  };
}
const scale = (r: Range, k: number): Range => ({ value: r.value * k, low: r.low * k, high: r.high * k });
const roundR = (r: Range): Range => ({ value: Math.round(r.value), low: Math.round(r.low), high: Math.round(r.high) });
const sig = (x: number) => Number(x.toPrecision(4));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const ratioTxt = (x: number) => (x >= 10 ? fmt(Math.round(x)) : x >= 1 ? x.toFixed(1) : x.toFixed(x >= 0.1 ? 2 : 3));
const rangeTxt = (r: Range) => `${fmt(Math.round(r.low))}–${fmt(Math.round(r.high))}`;

type Resolved = { ratio: Range; anchors: number; basis: "segment" | "all_segments" | "default"; seen: number };

/** Segment (≥3) → all segments (≥3) → default, excluding the company itself. */
function resolve(pool: Anchor[], self: number, segment: string, fallback: number, floor = 0, cap = Infinity): Resolved {
  const others = pool.filter((a) => a.company_id !== self);
  const seg = others.filter((a) => a.segment === segment);
  const clampR = (r: Range): Range => ({ value: Math.min(cap, Math.max(floor, r.value)), low: Math.max(floor, r.low), high: Math.min(cap, r.high) });
  if (seg.length >= MIN_ANCHORS) return { ratio: clampR(widen(logStats(seg.map((a) => a.ratio)))), anchors: seg.length, basis: "segment", seen: others.length };
  if (others.length >= MIN_ANCHORS)
    return { ratio: clampR(widen(logStats(others.map((a) => a.ratio)))), anchors: others.length, basis: "all_segments", seen: others.length };
  return {
    ratio: clampR({ value: fallback, low: fallback * DEFAULT_LOW, high: fallback * DEFAULT_HIGH }),
    anchors: 0,
    basis: "default",
    seen: others.length,
  };
}

function signalOf(row: ProxyInput, m: Method): number | null {
  const v =
    m === "installs" ? row.play_installs
    : m === "downloads" ? row.downloads_per_month
    : m === "reviews" ? row.review_per_day
    : m === "registered_users" ? row.registered_users
    : row.ios_ratings;
  return pos(v) ? v : null;
}

const isRecent = (year: number, now: number) => year > 0 && year >= now - 2;
/** 3+ years old: too old to anchor a modeled figure (complement of isRecent for dated figures). */
export const STALE_YEARS = 3;
export const isStale = (year: number | undefined, now: number) => !!year && year > 0 && year <= now - STALE_YEARS;
const goodConf = (c: Conf | null) => c === "high" || c === "medium";

// ---------------------------------------------------------------------------------------------
// Calibration
// ---------------------------------------------------------------------------------------------

/**
 * Build ratio tables from anchors: companies with a reported company-wide MAU, confidence medium/high,
 * dated within the last 3 years (year ≥ now − 2; unknown dates are not anchors).
 */
export function buildCalibration(rows: ProxyInput[], opts: { year?: number } = {}): Calibration {
  const year = opts.year ?? new Date().getFullYear();
  const ratios = Object.fromEntries(METHODS.map((m) => [m, [] as Anchor[]])) as Record<Method, Anchor[]>;
  const stickiness: Anchor[] = [];
  const anchors: Calibration["anchors"] = [];
  for (const r of rows) {
    if (!pos(r.reported_mau) || !goodConf(r.reported_mau_conf) || !isRecent(r.reported_mau_year, year)) continue;
    anchors.push({ company_id: r.company_id, segment: r.segment, year: r.reported_mau_year });
    for (const m of METHODS) {
      const s = signalOf(r, m);
      if (s == null) continue;
      const ratio = r.reported_mau / s;
      const b = RATIO_BOUNDS[m];
      if (b && (ratio < b[0] || ratio > b[1])) continue;
      ratios[m].push({ company_id: r.company_id, segment: r.segment, year: r.reported_mau_year, ratio });
    }
    const dauYear = r.reported_dau_year ?? 0;
    if (pos(r.reported_dau) && goodConf(r.reported_dau_conf) && (dauYear === 0 || isRecent(dauYear, year))) {
      const s = r.reported_dau / r.reported_mau;
      if (s > 0 && s <= 1) stickiness.push({ company_id: r.company_id, segment: r.segment, year: r.reported_mau_year, ratio: s });
    }
  }
  return { year, ratios, stickiness, anchors };
}

// ---------------------------------------------------------------------------------------------
// Modeling
// ---------------------------------------------------------------------------------------------

function methodEstimates(row: ProxyInput, cal: Calibration): (MethodEstimate & { seen: number })[] {
  const out: (MethodEstimate & { seen: number })[] = [];
  for (const m of METHODS) {
    const input = signalOf(row, m);
    if (input == null) continue;
    const res = resolve(cal.ratios[m], row.company_id, row.segment, defaultRatio(m, row.segment));
    const uplift = res.basis === "default" && ANDROID_ONLY[m] ? IOS_UPLIFT : 1;
    const ratio = scale(res.ratio, uplift);
    const mau = scale(ratio, input);
    const src =
      res.basis === "segment" ? `median of ${res.anchors} ${segLabel(row.segment)} companies that report MAU`
      : res.basis === "all_segments" ? `median of ${res.anchors} reporting companies across all segments`
      : `default ratio${res.seen ? ` (only ${res.seen} anchor${res.seen === 1 ? "" : "s"}, ${MIN_ANCHORS} needed)` : ", no anchors yet"}${uplift > 1 ? `, incl. ×${IOS_UPLIFT} iOS uplift` : ""}`;
    out.push({
      method: m,
      label: METHOD_INFO[m].label,
      input,
      ratio: ratio.value,
      mau,
      anchors: res.anchors,
      basis: res.basis,
      seen: res.seen,
      note: `${fmt(Math.round(input))} ${METHOD_INFO[m].unit} × ${ratioTxt(ratio.value)} MAU each (${src}) ≈ ${fmt(Math.round(mau.value))} MAU, range ${rangeTxt(mau)}.`,
    });
  }
  return out;
}

function combine(ms: MethodEstimate[]): Range {
  const value = logMedian(ms.map((m) => m.mau.value));
  const low = Math.min(value, logMedian(ms.map((m) => m.mau.low)));
  const high = Math.max(value, logMedian(ms.map((m) => m.mau.high)));
  return { value, low, high };
}

function stickinessFor(row: ProxyInput, cal: Calibration): { range: Range; basis: StickinessBasis; anchors: number; seen: number } {
  if (pos(row.reported_mau) && pos(row.reported_dau) && row.reported_dau <= row.reported_mau) {
    const v = row.reported_dau / row.reported_mau;
    return { range: { value: v, low: v, high: v }, basis: "company", anchors: 1, seen: 1 };
  }
  const res = resolve(cal.stickiness, row.company_id, row.segment, defaultStickiness(row.segment), 0.005, 1);
  return { range: res.ratio, basis: res.basis, anchors: res.anchors, seen: res.seen };
}

/** Methods that disagree by more than this are low, whatever else is true. */
export const MAX_AGREE_SPREAD = 3;

function methodConfidence(ms: MethodEstimate[]): { conf: Conf | null; spread: number } {
  if (!ms.length) return { conf: null, spread: 1 };
  const pts = ms.map((m) => m.mau.value);
  const spread = Math.max(...pts) / Math.min(...pts);
  if (ms.length >= 2 && spread > MAX_AGREE_SPREAD) return { conf: "low", spread };
  const allCal = ms.every((m) => m.basis !== "default" && m.anchors >= MIN_ANCHORS);
  if (ms.length >= 3 && allCal && spread <= 2) return { conf: "high", spread };
  if (ms.length >= 2 || ms[0].anchors >= 5) return { conf: "medium", spread };
  return { conf: "low", spread };
}

const methodList = (ms: MethodEstimate[]) => ms.map((m) => m.label).join(", ");

/** Confidence of a figure derived from another through stickiness: at most medium; low on an uncalibrated default. */
function derivedConf(from: Conf, basis: StickinessBasis): Conf {
  return basis === "default" ? "low" : minConf(from, "medium");
}
const derivedReason = (basis: StickinessBasis, from: string) =>
  basis === "default"
    ? "derived with an uncalibrated default stickiness, so low"
    : `derived from the ${from} with a stickiness modeled from peers, so at most medium`;

function calibrationBullet(ms: (MethodEstimate & { seen: number })[], segment: string): string {
  const cal = ms.filter((m) => m.basis !== "default");
  const def = ms.filter((m) => m.basis === "default");
  const parts: string[] = [];
  if (cal.length) {
    parts.push(
      "Ratios calibrated on companies that report MAU: " +
        cal.map((m) => `${m.label} on ${m.anchors} ${m.basis === "segment" ? `${segLabel(segment)} companies` : "companies (all segments)"}`).join("; "),
    );
  }
  if (def.length) parts.push(`${cal.length ? "default" : "Default"} ratios (not calibrated, too few anchors) for ${methodList(def)}`);
  return parts.join("; ") + ".";
}

function stickBullet(st: ReturnType<typeof stickinessFor>, segment: string, lead = "Stickiness"): string {
  if (st.basis === "company") return `${lead} ${pct(st.range.value)} (DAU/MAU) comes from this company's own reported figures.`;
  if (st.basis === "default")
    return `${lead} (DAU/MAU) ${pct(st.range.value)} is a ${segLabel(segment)} default${st.seen ? ` (only ${st.seen} companies report both MAU and DAU)` : " (no company reports both MAU and DAU yet)"}.`;
  return `${lead} (DAU/MAU) ${pct(st.range.value)} is the median of ${st.anchors} ${st.basis === "segment" ? segLabel(segment) : "reporting"} companies that report both MAU and DAU (IQR ${pct(st.range.low)}–${pct(st.range.high)}).`;
}

export function modelScale(input: ProxyInput, cal: Calibration, bar = 1_000_000): ModeledScale {
  const ms = methodEstimates(input, cal);
  const methods: MethodEstimate[] = ms.map((m) => {
    const { seen, ...rest } = m;
    void seen;
    return { ...rest, ratio: sig(rest.ratio), mau: roundR(rest.mau) };
  });
  // A stale (3+ years old) reported MAU / DAU does not drive the model when anything current exists:
  // live store signals, or the other metric reported recently.
  const mauStale = pos(input.reported_mau) && isStale(input.reported_mau_year, cal.year);
  const dauStale = pos(input.reported_dau) && isStale(input.reported_dau_year, cal.year);
  const mauFresh = pos(input.reported_mau) && !mauStale;
  const dauFresh = pos(input.reported_dau) && !dauStale;
  const dropMau = mauStale && (methods.length > 0 || dauFresh);
  const dropDau = dauStale && (methods.length > 0 || mauFresh);
  const row: ProxyInput = {
    ...input,
    ...(dropMau ? { reported_mau: null, reported_mau_conf: null, reported_mau_year: 0 } : {}),
    ...(dropDau ? { reported_dau: null, reported_dau_conf: null, reported_dau_year: 0 } : {}),
  };
  const stale_reported: NonNullable<ModeledScale["stale_reported"]> = [];
  if (dropMau) stale_reported.push({ metric: "MAU", value: input.reported_mau!, year: input.reported_mau_year });
  if (dropDau) stale_reported.push({ metric: "DAU", value: input.reported_dau!, year: input.reported_dau_year ?? 0 });
  const staleContext = stale_reported.length
    ? `${stale_reported.map((s) => `A ${s.year} ${s.metric} of ${fmt(s.value)}`).join(" and ")} ${stale_reported.length > 1 ? "exist" : "exists"} but ${stale_reported.length > 1 ? "are" : "is"} too old (3+ years) to anchor this estimate; modeled from current signals instead.`
    : null;

  // Fresh product-scope MAU: a lower bound on company MAU.
  const pm = pos(input.product_mau) && (input.product_mau_year ?? 0) >= cal.year - 1 ? input.product_mau : null;
  const pmClampable = pm != null && goodConf(input.product_mau_conf ?? null);
  const pmName = input.product_mau_label || "one product";
  let product_floor: ModeledScale["product_floor"] = pm != null ? { value: pm, year: input.product_mau_year!, label: input.product_mau_label ?? null, clamped: false } : null;
  /** Raise a modeled MAU range to the product floor (only when confident; never above a registered-users cap). */
  const applyFloor = (mau: Range): Range => {
    if (!pmClampable || pm == null || mau.low >= pm) return mau;
    if (pos(row.registered_users) && pm > row.registered_users) return mau; // inconsistent inputs: don't force it
    product_floor = { ...product_floor!, clamped: true };
    return { value: Math.max(mau.value, pm), low: Math.max(mau.low, pm), high: Math.max(mau.high, pm) };
  };
  const floorBullet = (clamped: boolean, reportedMau?: number): string | null => {
    if (pm == null) return null;
    const base = `${pmName} alone reports ${fmt(pm)} MAU (${input.product_mau_year}), a lower bound: company MAU covers it and more`;
    if (reportedMau != null && reportedMau < pm) return `${base}, yet the reported company MAU is lower, so the reported figure may be partial.`;
    if (clamped) return `${base}; the modeled MAU was raised to at least this.`;
    if (!pmClampable) return `${base} (low-confidence source, so not used to raise the estimate).`;
    return `${base}; the estimate is already above it.`;
  };

  const st = stickinessFor(row, cal);
  const stickiness = { value: st.range.value, basis: st.basis, anchors: st.anchors };
  const hasMau = pos(row.reported_mau);
  const hasDau = pos(row.reported_dau);
  const reported = { mau: hasMau, dau: hasDau };
  // only reachable when nothing current exists: a stale figure is still shown, at low confidence
  const staleShown = (hasMau && isStale(row.reported_mau_year, cal.year)) || (hasDau && isStale(row.reported_dau_year, cal.year));
  const why: string[] = [];
  const inTop = row.best_rank != null && row.best_rank <= 100;
  const staleNote = (label: string, y: number | undefined) =>
    y && y > 0 && y <= cal.year - 3 ? `The reported ${label} is from ${y}, 3+ years old: treat it with caution.` : null;
  const crossCheck = (target: number, label: string): string | null => {
    if (!methods.length) return null;
    const c = combine(methods);
    const k = c.value / target;
    const dir = k >= 1 ? `${k.toFixed(1)}× above` : `${(1 / k).toFixed(1)}× below`;
    return `Cross-check: ${methods.length} store/user signal${methods.length > 1 ? "s" : ""} (${methodList(methods)}) model ≈ ${fmt(Math.round(c.value))} MAU, ${dir} the reported ${label}${k > 3 ? ", so the reported figure may be partial or old" : ""}.`;
  };
  const exact = (v: number): Range => ({ value: v, low: v, high: v });
  const finish = (mau: Range | null, dau: Range | null, mauConf: Conf | null, dauConf: Conf | null): ModeledScale => {
    let above_bar: boolean | null = null;
    if (mau) {
      above_bar = mau.value >= bar;
      if (mau.low < bar && mau.high >= bar && mau.low !== mau.high)
        why.splice(1, 0, `The range ${rangeTxt(mau)} straddles the ${fmt(bar)} bar; the point estimate is ${above_bar ? "above" : "below"} it.`);
    }
    if (staleShown && ((mauConf && mauConf !== "low") || (dauConf && dauConf !== "low"))) {
      if (mauConf) mauConf = "low";
      if (dauConf) dauConf = "low";
      why.push("Confidence lowered to low: the only figures on file are 3+ years old and no current store signal is available.");
    }
    return {
      mau: mau && roundR(mau), dau: dau && roundR(dau), reported, stickiness: { ...stickiness, value: sig(stickiness.value) }, methods,
      confidence: mauConf, mau_confidence: mauConf, dau_confidence: dauConf,
      why: why.filter(Boolean).slice(0, 6), above_bar, stale_reported, product_floor,
    };
  };

  // 1. Both reported: show them as-is; methods are only a cross-check.
  if (hasMau && hasDau) {
    const mc = row.reported_mau_conf ?? "low";
    const dc = row.reported_dau_conf ?? "low";
    why.push(`MAU ${fmt(row.reported_mau!)} and DAU ${fmt(row.reported_dau!)} are both reported, shown as-is (not modeled).`);
    why.push(`MAU confidence ${mc}, DAU confidence ${dc}: each keeps its own source's confidence.`);
    why.push(stickBullet(st, row.segment));
    const fb = floorBullet(false, row.reported_mau!);
    if (fb) why.push(fb);
    const cc = crossCheck(row.reported_mau!, "MAU");
    if (cc) why.push(cc);
    const s = staleNote("MAU", row.reported_mau_year);
    if (s) why.push(s);
    return finish(exact(row.reported_mau!), exact(row.reported_dau!), mc, dc);
  }

  // 2. MAU reported, DAU modeled = MAU × stickiness.
  if (hasMau) {
    const mau = row.reported_mau!;
    const mc: Conf = row.reported_mau_conf ?? "low";
    const dc = derivedConf(mc, st.basis);
    why.push(`MAU ${fmt(mau)} is reported (shown as-is); DAU is modeled as MAU × stickiness ≈ ${fmt(Math.round(mau * st.range.value))}.`);
    why.push(stickBullet(st, row.segment));
    why.push(`MAU confidence ${mc} (its source's). DAU confidence ${dc}: ${derivedReason(st.basis, "reported MAU")}.`);
    if (staleContext) why.splice(1, 0, staleContext);
    const fb = floorBullet(false, mau);
    if (fb) why.push(fb);
    const cc = crossCheck(mau, "MAU");
    if (cc) why.push(cc);
    const s = staleNote("MAU", row.reported_mau_year);
    if (s) why.push(s);
    return finish(exact(mau), scale(st.range, mau), mc, dc);
  }

  // 3. Only DAU reported: MAU = DAU / stickiness, and never below DAU.
  if (hasDau) {
    const dau = row.reported_dau!;
    const mau: Range = applyFloor({
      value: Math.max(dau, dau / st.range.value),
      low: Math.max(dau, dau / st.range.high),
      high: Math.max(dau, dau / st.range.low),
    });
    const dc: Conf = row.reported_dau_conf ?? "low";
    const mc = derivedConf(dc, st.basis);
    why.push(`DAU ${fmt(dau)} is reported; MAU is modeled as DAU ÷ stickiness ≈ ${fmt(Math.round(mau.value))} (range ${rangeTxt(mau)}). MAU is always ≥ DAU.`);
    why.push(stickBullet(st, row.segment));
    why.push(`DAU confidence ${dc} (its source's). MAU confidence ${mc}: ${derivedReason(st.basis, "reported DAU")}.`);
    if (staleContext) why.splice(1, 0, staleContext);
    const fb = floorBullet(product_floor?.clamped ?? false);
    if (fb) why.splice(staleContext ? 2 : 1, 0, fb);
    if (methods.length) {
      const c = combine(methods);
      why.push(`Cross-check: ${methodList(methods)} model ≈ ${fmt(Math.round(c.value))} MAU (range ${rangeTxt(c)}).`);
    }
    const s = staleNote("DAU", row.reported_dau_year);
    if (s) why.push(s);
    return finish(mau, exact(dau), mc, dc);
  }

  // 4. Nothing reported: model MAU from signals, DAU = MAU × stickiness.
  if (!methods.length) {
    why.push("No company-wide MAU or DAU has been reported.");
    if (pm != null) why.push(`${pmName} alone reports ${fmt(pm)} MAU (${input.product_mau_year}): a lower bound on company MAU, not a company figure.`);
    why.push("No store signal (Play installs, downloads, review velocity, iOS ratings) or registered-user count is on file, so no estimate is possible.");
    return finish(null, null, null, null);
  }
  let mau = combine(methods);
  const capped = pos(row.registered_users) && mau.value > row.registered_users;
  if (pos(row.registered_users)) {
    const u = row.registered_users;
    mau = { value: Math.min(mau.value, u), low: Math.min(mau.low, u), high: Math.min(mau.high, u) };
  }
  mau = applyFloor(mau);
  const { conf: base, spread } = methodConfidence(methods);
  const conf = base!;
  const dauConf = derivedConf(conf, st.basis);

  why.push(
    `Modeled, not reported: no ${stale_reported.length ? "current " : ""}company-wide MAU or DAU found. Estimate ≈ ${fmt(Math.round(mau.value))} MAU (range ${rangeTxt(mau)}).`,
  );
  // context bullets go early so finish()'s 6-bullet cap keeps them
  const fb = floorBullet(product_floor?.clamped ?? false);
  const context = [staleContext, fb].filter(Boolean).join(" ");
  if (context) why.push(context);
  why.push(
    methods.length >= 2
      ? `${methods.length} independent signals ${spread <= MAX_AGREE_SPREAD ? `agree within ${spread.toFixed(1)}×` : `are spread ${spread.toFixed(1)}× apart`} (${methodList(methods)}).`
      : `Only one signal (${methodList(methods)}), so there is nothing to cross-check it against.`,
  );
  why.push(calibrationBullet(ms, row.segment));
  const allCal = methods.every((m) => m.basis !== "default");
  const reason =
    base === "high" ? `≥3 signals, all calibrated on ≥${MIN_ANCHORS} anchors, within 2× of each other`
    : base === "medium"
      ? methods.length === 1
        ? `one signal, but calibrated on ${methods[0].anchors} anchors`
        : `${methods.length} signals within 3×${methods.length < 3 ? "; high needs ≥3" : !allCal ? "; high needs every ratio calibrated" : "; high needs them within 2×"}`
      : methods.length === 1
        ? methods[0].basis === "default"
          ? "one signal with an uncalibrated default ratio"
          : `one signal calibrated on only ${methods[0].anchors} anchors (medium needs ≥5)`
        : `signals spread ${spread.toFixed(1)}× apart (>${MAX_AGREE_SPREAD}×: the methods disagree, so low regardless of anything else)`;
  why.push(`MAU confidence ${base}: ${reason}.`);
  why.push(`${stickBullet(st, row.segment, "DAU = MAU × stickiness. Stickiness")} DAU confidence ${dauConf}: ${derivedReason(st.basis, "modeled MAU")}.`);
  if (inTop) why.push(`Ranked #${row.best_rank} in an India Finance chart: context only. Rank never raises a modeled confidence and is not used to size.`);
  if (capped) why.push(`Capped at the reported ${fmt(row.registered_users!)} registered users/customers (MAU cannot exceed them).`);
  else if (cal.anchors.length) {
    const ys = cal.anchors.map((a) => a.year);
    why.push(`Calibration uses reported figures dated ${Math.min(...ys)}–${Math.max(...ys)}; store signals are the latest snapshots.`);
  }
  return finish(mau, scale(st.range, mau.value), conf, dauConf);
}

/** Convenience: calibrate on all rows, then model each. */
export function modelAll(rows: ProxyInput[], bar = 1_000_000, opts: { year?: number } = {}): Map<number, ModeledScale> {
  const cal = buildCalibration(rows, opts);
  return new Map(rows.map((r) => [r.company_id, modelScale(r, cal, bar)]));
}
