import { isOneOf } from "@/lib/guards-core";
import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { allEvidence, stateOf, EVIDENCE_KINDS } from "@/lib/lib-evidence";

/** The evidence library with the page's filters; evidence on systems the user can't see is left out. */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams, kind = isOneOf(EVIDENCE_KINDS, q.get("kind") ?? "") ? q.get("kind")! : "", state = q.get("state") ?? "";
  const rows = allEvidence(u).map((e) => ({ e, st: stateOf(e) })).filter((x) => (!kind || x.e.kind === kind) && (!state || x.st === state))
    .map(({ e, st }) => [e.control_ref, e.control_title, e.kind, e.title, e.reference, e.source_product, e.system ?? "Organization", e.artifact ?? "", e.collected_on ?? "", e.valid_until ?? "", st, e.review, e.reviewer ?? "", e.reviewed_at ?? "", e.review_note, e.adder ?? "", e.added_at]);
  audit(u, "Exported evidence library", { details: { rows: rows.length, kind: kind || undefined, state: state || undefined } });
  const head = ["Control", "Control Title", "Kind", "Title", "Reference", "Source Product", "Scope", "File", "Collected", "Valid Until", "State", "Review", "Reviewed By", "Reviewed At", "Review Note", "Added By", "Added At"];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([head, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="evidence_library_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
