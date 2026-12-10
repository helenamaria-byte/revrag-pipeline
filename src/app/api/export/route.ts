import { connection } from "next/server";
import { q } from "@/lib/db";
import { listCompanies } from "@/lib/queries";
import { segmentLabel } from "@/lib/constants";
import { domainOf } from "@/lib/gemini";

function cell(v: unknown): string {
  if (v == null) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  // neutralise spreadsheet formula injection from scraped text
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csv(header: string[], rows: unknown[][], filename: string) {
  const lines = [header.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))];
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
}

const DOWNLOAD_METRICS = ["installs", "downloads"];
const today = () => new Date().toISOString().slice(0, 10);

function splitName(full: string | null | undefined) {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}

/** Research sheet: every company, typed columns. The deciding metric is labelled as what it is (never a non-MAU value in an MAU column). */
async function research() {
  const rows = await listCompanies({});
  const header = [
    "company_id", "name", "segment", "website", "domain", "verdict", "evidence_class",
    "deciding_metric", "deciding_value", "unit", "scope", "as_of", "source_url", "confidence",
    "dau_reported", "stickiness_dau_mau", "stickiness_dau_as_of", "stickiness_mau_as_of",
    "play_installs_precise", "play_review_activity_per_day", "play_review_window_days",
    "android_downloads_per_month", "android_downloads_window_days",
    "top_signal_type", "top_signal_date", "top_signal_url", "top_pain",
    "contact_name", "contact_title", "contact_source_url", "draft_status", "pipeline_stage", "blockers",
  ];
  const out = rows.map((r) => {
    const metric: string | null = r.mau_metric ?? null;
    const unit = metric ? (DOWNLOAD_METRICS.includes(metric.toLowerCase()) ? "downloads" : "users") : "";
    const pair = r.stickiness_pair ?? null;
    const sig = r.why_now ?? r.top_signal ?? null;
    return [
      r.id, r.name, segmentLabel(r.segment), r.website ?? "", r.website ? domainOf(r.website) : "",
      r.verdict ?? "not_run", r.evidence_class,
      metric, r.mau_value ?? r.mau_band, unit, r.evidence_scope ?? r.name, r.mau_as_of, r.mau_source_url, r.confidence,
      pair?.dau ?? "", pair && r.stickiness != null ? r.stickiness : "", pair?.dau_as_of ?? "", pair?.mau_as_of ?? "",
      r.play_installs_exact, r.review_activity?.per_day ?? "", r.review_activity?.window_days ?? "",
      r.downloads_per_month, r.downloads_per_month != null ? r.downloads_days : "",
      sig?.type, sig?.event_date ?? "", sig?.url, r.top_pain ? `${r.top_pain.label} (${Math.round((r.top_pain.share ?? 0) * 100)}%)` : "",
      r.contact?.full_name, r.contact?.title, r.contact?.source_url, r.draft_status, r.readiness?.stage ?? r.stage,
      (r.readiness?.blockers ?? []).join("; "),
    ];
  });
  return csv(header, out, `revrag-research-${today()}.csv`);
}

/** CRM import (verify mapping in a test portal): only pass + approved current draft + sourced contact. Emails only if stored, never guessed. */
async function crm() {
  const rows = await q(
    `SELECT c.id, c.name, c.website, ql.reason, ql.evidence_class,
       ct.full_name, ct.title, ct.source_url AS contact_source_url, to_jsonb(ct)->>'email' AS email, ct.linkedin_url,
       d.subject, d.body, d.reviewed_at
     FROM companies c
     JOIN qualifications ql ON ql.company_id=c.id AND ql.verdict='pass'
     JOIN LATERAL (SELECT * FROM drafts WHERE company_id=c.id AND status<>'discarded' ORDER BY updated_at DESC LIMIT 1) d ON d.status='approved'
     JOIN contacts ct ON ct.id = d.contact_id AND ct.source_url IS NOT NULL AND ct.source_url <> ''
     ORDER BY c.name`,
  );
  const header = [
    "company_id", "company_name", "company_domain", "contact_first_name", "contact_last_name", "job_title",
    "contact_source_url", "email", "linkedin_url", "scale_evidence", "approved_subject", "approved_body", "reviewed_at",
  ];
  const out = rows.map((r) => {
    const n = splitName(r.full_name);
    return [
      r.id, r.name, r.website ? domainOf(r.website) : "", n.first, n.last, r.title, r.contact_source_url,
      r.email ?? "", r.linkedin_url ?? "", r.reason, r.subject, r.body,
      r.reviewed_at ? new Date(r.reviewed_at).toISOString() : "",
    ];
  });
  return csv(header, out, `revrag-crm-approved-${today()}.csv`);
}

export async function GET(req: Request) {
  await connection();
  try {
    const kind = new URL(req.url).searchParams.get("kind") || "research";
    if (kind === "crm") return await crm();
    if (kind === "research") return await research();
    return Response.json({ error: "kind must be research or crm" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
