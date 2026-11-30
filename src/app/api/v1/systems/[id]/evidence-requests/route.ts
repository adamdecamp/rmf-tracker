import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { requestsFor, requestFiles } from "@/lib/evidence";

export const dynamic = "force-dynamic";

/** A system's evidence requests: what was asked of whom, the response and review, the files, and the control or framework requirement each is for. Filter: status. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const status = new URL(req.url).searchParams.get("status");
  const rows = requestsFor(s.id).filter((r) => !status || r.status.toLowerCase() === status.toLowerCase());
  audit(c.user, "API: read evidence requests", { system: s.id, details: { via: c.via, rows: rows.length } });
  return json({
    system: { id: s.id, name: s.name, acronym: s.acronym },
    requests: rows.map((r) => ({
      id: r.id, title: r.title, detail: r.detail || null, status: r.status, due_date: r.due_date, created_at: r.created_at,
      requested_by: r.requester, assignee: r.assignee, response: r.response || null, responded_by: r.responder, responded_at: r.responded_at,
      reviewed_by: r.reviewer, reviewed_at: r.reviewed_at, review_note: r.review_note || null,
      control: r.control_label ?? null, assessment: r.assessment ?? null,
      framework_requirement: r.profile_assessment_id ? { assessment_id: r.profile_assessment_id, assessment: r.profile_assessment ?? null, requirement: r.profile_req_ref } : null,
      files: requestFiles(r.id).map((f) => ({ id: f.id, title: f.title, filename: f.filename, sha256: f.sha256, uploaded_at: f.uploaded_at })),
    })),
  });
}
