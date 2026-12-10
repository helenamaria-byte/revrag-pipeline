import { q, one } from "./db";
import { getSender, Sender } from "./settings";

/** Stages a human has moved the card into: readiness never moves these. */
export const MANUAL_STAGES = ["contacted", "meeting", "won", "lost"];

export const CAUTION_PREFIX = "Caution:";

export type Readiness = { stage: string; blockers: string[] };

/** Blockers that stop "ready to contact" (Caution items are warnings only). */
export function blocking(blockers: string[] | null | undefined): string[] {
  return (blockers ?? []).filter((b) => !b.startsWith(CAUTION_PREFIX));
}

type State = {
  verdict: string | null;
  evidence_class: string | null;
  contact_name: string | null;
  draft_status: string | null;
  current_stage: string | null;
};

/** Pure derivation, shared by recompute and by read-side queries. */
export function deriveReadiness(s: State, sender: Sender): Readiness {
  const blockers: string[] = [];
  const v = s.verdict;
  if (!v) blockers.push("Not qualified yet");
  else if (v.startsWith("fail")) blockers.push("Screened out");
  else if (v === "needs_review") blockers.push("Scale needs review");
  if (s.evidence_class === "proxy_lead") blockers.push(`${CAUTION_PREFIX} Proxy lead: confirm scale`);
  if (!s.contact_name) blockers.push("No sourced contact");
  if (s.draft_status !== "approved" && s.draft_status !== "sent_manually") blockers.push("Draft not approved");
  if (!sender.sender_name.trim()) blockers.push("Sender identity missing");

  let stage: string;
  if (v?.startsWith("fail")) stage = "disqualified";
  else if (!v) stage = s.current_stage && s.current_stage !== "ready_to_contact" ? s.current_stage : "new";
  else if (v === "needs_review" || !s.contact_name) stage = "researching";
  else if (blocking(blockers).length) stage = "qualified"; // UI label: "Draft review"
  else stage = "ready_to_contact";
  return { stage, blockers };
}

const STATE_SQL = `
  SELECT c.id, ql.verdict, ql.evidence_class, p.stage AS current_stage,
    (SELECT full_name FROM contacts x WHERE x.company_id=c.id ORDER BY id LIMIT 1) AS contact_name,
    (SELECT status FROM drafts d WHERE d.company_id=c.id AND d.status<>'discarded' ORDER BY updated_at DESC LIMIT 1) AS draft_status
  FROM companies c
  LEFT JOIN qualifications ql ON ql.company_id=c.id
  LEFT JOIN pipeline p ON p.company_id=c.id`;

async function write(companyId: number, current: string | null, r: Readiness) {
  const manual = current != null && MANUAL_STAGES.includes(current);
  await q(
    `INSERT INTO pipeline(company_id, stage, blockers) VALUES ($1,$2,$3)
     ON CONFLICT (company_id) DO UPDATE SET
       stage = CASE WHEN pipeline.stage = ANY($4) THEN pipeline.stage ELSE EXCLUDED.stage END,
       blockers = EXCLUDED.blockers, updated_at = now()`,
    [companyId, manual ? current : r.stage, JSON.stringify(r.blockers), MANUAL_STAGES],
  );
}

/** Derive and store pipeline.stage + pipeline.blockers for one company. Cards in contacted/meeting/won/lost keep their stage. */
export async function recomputeReadiness(companyId: number, sender?: Sender): Promise<Readiness | null> {
  const s = await one<State & { id: number }>(`${STATE_SQL} WHERE c.id=$1`, [companyId]);
  if (!s) return null;
  const r = deriveReadiness(s, sender ?? (await getSender()));
  await write(companyId, s.current_stage, r);
  const manual = s.current_stage != null && MANUAL_STAGES.includes(s.current_stage);
  return { stage: manual ? s.current_stage! : r.stage, blockers: r.blockers };
}

export async function recomputeAll(): Promise<Record<string, number>> {
  const sender = await getSender();
  const rows = await q<State & { id: number }>(`${STATE_SQL} ORDER BY c.id`);
  const counts: Record<string, number> = {};
  let i = 0;
  const worker = async () => {
    while (i < rows.length) {
      const s = rows[i++];
      const r = deriveReadiness(s, sender);
      await write(s.id, s.current_stage, r);
      const stage = s.current_stage && MANUAL_STAGES.includes(s.current_stage) ? s.current_stage : r.stage;
      counts[stage] = (counts[stage] ?? 0) + 1;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return counts;
}

/** Suggested next action for a card. */
export function nextAction(r: Readiness, contactName: string | null, stage?: string | null): string {
  const st = stage ?? r.stage;
  if (st === "contacted") return "Follow up";
  if (st === "meeting") return "Prepare meeting";
  if (st === "won" || st === "lost") return "Closed";
  const b = r.blockers;
  if (b.includes("Screened out")) return "Screened out";
  if (b.includes("Not qualified yet")) return "Run qualification";
  if (b.includes("Scale needs review")) return "Confirm scale";
  if (b.includes("No sourced contact")) return "Find a contact";
  if (b.includes("Draft not approved")) return "Review draft";
  if (b.includes("Sender identity missing")) return "Set sender identity";
  return contactName ? `Contact ${contactName}` : "Contact";
}
