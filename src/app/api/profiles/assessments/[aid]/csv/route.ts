import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { profileReqs, assessable } from "@/lib/profiles";
import { assessmentById, resultsOf, scoreOf } from "@/lib/profile-assess";
import { findingsForRequirement } from "@/lib/lib-findings";

export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const a = assessmentById(u, Number((await params).aid));
  if (!a) return new Response("Not found", { status: 404 });
  const titles = new Map(profileReqs(a.profile_id).filter(assessable).map((r) => [r.ref, r.title]));
  const sc = scoreOf(a);
  const head = ["Requirement", "Title", "Result", "Implementation", "Evidence", "Evidence Reference", "Evidence Collected", "Remediation", "Not Applicable Because", "Note", "Previously (reference only)", "Assessed By", "Assessed At", "Tool Findings on Mapped Controls (context)"];
  const rows = resultsOf(a.id).map((r) => [r.req_ref, titles.get(r.req_ref) ?? "", r.result, r.implementation, r.evidence, [r.artifact, r.evidence_ref].filter(Boolean).join(" · "), r.evidence_on ?? "", r.remediation, r.justification, r.note, r.previously, r.assessor_name ?? "", r.assessed_at ?? "", findingsForRequirement(u, a.profile_id, r.req_ref, a.system_id).summary.text]);
  const about = [[`${a.name}: ${a.profile} ${a.edition}, ${a.system ?? "Organization"}, ${a.type}, ${a.status}`], [sc.explain]];
  audit(u, "Exported profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { rows: rows.length } });
  const name = `${a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60)}_${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([...about, [], head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
