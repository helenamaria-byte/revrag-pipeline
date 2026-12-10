import { connection } from "next/server";
import { listCompanies } from "@/lib/queries";
import { segmentLabel } from "@/lib/constants";
import { domainOf } from "@/lib/gemini";

function cell(v: unknown): string {
  if (v == null) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const VERDICT: Record<string, string> = {
  pass: "Pass", needs_review: "Needs review", fail_below_bar: "Fail: below bar", fail_no_data: "Fail: no public data found",
};

export async function GET(req: Request) {
  await connection();
  const u = new URL(req.url);
  const verdicts = (u.searchParams.get("verdict") || "").split(",").filter(Boolean);
  const rows = await listCompanies({ verdicts });
  const header = [
    "Company name", "Company domain", "Industry segment", "MAU estimate", "MAU proxy", "MAU source URL", "Confidence",
    "Verdict", "Reason", "Play installs (precise)", "Android downloads/month", "Play reviews/day (engagement)", "Store rank", "3-yr CAGR", "Top signal", "Signal URL", "Contact first name", "Contact last name",
    "Job title", "Contact source URL", "Fit score", "Score breakdown", "Email subject", "Email body", "Draft status", "Pipeline stage",
  ];
  const lines = [header.join(",")];
  for (const r of rows) {
    const [first, ...rest] = (r.contact?.full_name ?? "").split(" ");
    const mau = r.mau_value != null && r.mau_metric === "MAU" ? r.mau_value : r.mau_band ?? r.mau_value;
    lines.push(
      [
        r.name, r.website ? domainOf(r.website) : "", segmentLabel(r.segment), mau, r.mau_proxy, r.mau_source_url, r.confidence,
        r.verdict ? VERDICT[r.verdict] : "Not run", r.reason, r.play_installs_exact, r.downloads_per_month, r.review_per_day, r.best_rank ? `#${r.best_rank} ${r.best_rank_chart}` : "",
        r.cagr != null ? `${(r.cagr * 100).toFixed(1)}%` : "", r.top_signal?.summary, r.top_signal?.url, first || "", rest.join(" "),
        r.contact?.title, r.contact?.source_url, r.score_total, r.score_breakdown, r.draft_subject, r.draft_body, r.draft_status, r.stage,
      ].map(cell).join(","),
    );
  }
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="revrag-pipeline-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
