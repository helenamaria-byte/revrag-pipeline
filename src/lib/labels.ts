/**
 * Display-layer names for qualification verdicts. The stored verdict values (pass / needs_review /
 * fail_below_bar / fail_no_data) never change; every page maps them through here so the wording stays consistent.
 *
 * Missing evidence is not a rejection: fail_no_data reads "Insufficient evidence", and only fail_below_bar
 * (evidence shows scale under the bar) is "Below threshold".
 */

export type QualStatus = "qualified" | "needs_review" | "below_threshold" | "insufficient_evidence" | "not_screened";

export const QUAL_STATUSES: QualStatus[] = ["qualified", "needs_review", "below_threshold", "insufficient_evidence", "not_screened"];

export const QUAL_INFO: Record<QualStatus, { label: string; tone: "green" | "amber" | "red" | "slate" | "gray"; explain: string }> = {
  qualified: { label: "Qualified", tone: "green", explain: "Evidence clears the ICP MAU bar." },
  needs_review: { label: "Needs review", tone: "amber", explain: "Borderline or low-confidence evidence: a person should confirm scale." },
  below_threshold: { label: "Below threshold", tone: "red", explain: "Current evidence shows scale under the ICP MAU bar." },
  insufficient_evidence: {
    label: "Insufficient evidence",
    tone: "slate",
    explain: "No usable public scale figure was found. This is not a rejection: scale is unknown, not small.",
  },
  not_screened: { label: "Not screened", tone: "gray", explain: "Qualification has not run for this company yet." },
};

/** Stored verdict → display status. */
export function qualStatus(verdict: string | null | undefined): QualStatus {
  switch (verdict) {
    case "pass":
      return "qualified";
    case "needs_review":
      return "needs_review";
    case "fail_below_bar":
      return "below_threshold";
    case "fail_no_data":
      return "insufficient_evidence";
    default:
      return "not_screened";
  }
}

/** Display status → stored verdict (null for not screened). */
export function statusVerdict(s: QualStatus): string | null {
  return { qualified: "pass", needs_review: "needs_review", below_threshold: "fail_below_bar", insufficient_evidence: "fail_no_data", not_screened: null }[s];
}

export const qualLabel = (verdict: string | null | undefined) => QUAL_INFO[qualStatus(verdict)].label;

export const isQualStatus = (s: string | null | undefined): s is QualStatus => QUAL_STATUSES.includes(s as QualStatus);

/**
 * "Needs verification": our modeled MAU (any confidence) reaches the ICP bar, yet the verdict is not a pass.
 * The account may be big enough; a person should look for a reported figure before writing it off.
 */
export function needsVerification(
  verdict: string | null | undefined,
  modeledMau: number | null | undefined,
  modeledConf: string | null | undefined,
  bar: number | null | undefined,
): boolean {
  if (verdict !== "fail_no_data" && verdict !== "needs_review" && verdict !== "fail_below_bar") return false;
  if (modeledMau == null || !modeledConf || !(bar != null && bar > 0)) return false;
  return modeledMau >= bar;
}

export const NEEDS_VERIFICATION_TIP =
  "Our modeled MAU reaches the ICP bar, but the verdict is not a pass. Look for a reported MAU before ruling this account out.";

/**
 * Readiness says "Screened out" for every fail verdict; for insufficient evidence that reads as a rejection.
 * Display-only override: point the rep at the missing evidence instead.
 */
export function displayNextAction(verdict: string | null | undefined, needsVerify: boolean, nextAction: string | null | undefined): string | null {
  if (verdict === "fail_no_data") return needsVerify ? "Verify scale (modeled MAU ≥ bar)" : "Find a reported MAU";
  if (needsVerify && verdict === "fail_below_bar") return "Verify scale (modeled MAU ≥ bar)";
  return nextAction ?? null;
}
