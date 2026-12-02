import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv } from "@/lib/oscal";
import { contractsFor } from "@/lib/contracts";
import { target } from "@/lib/frameworks-core";

export const dynamic = "force-dynamic";

const HEAD = ["Contract", "Title", "Customer", "CMMC Status Required", "Involves", "Starts", "Ends", "Active", "Eligibility", "Problems", "Linked Systems",
  "Subcontractor", "Subcontractor CAGE", "Subcontractor Handles", "Subcontractor Needs", "Set for Subcontract", "Subcontractor Status", "Conditional", "Status Date",
  "Assessment UID", "Last Affirmation", "Checked in SPRS", "Flow-down Standing", "Detail"];

/** The contracts the user can see, one row per subcontractor (or one row for a contract without any), as CSV. */
export async function GET() {
  const off = moduleGate("frameworks");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const today = new Date().toISOString().slice(0, 10);
  const label = (id: string | null | undefined) => (id ? target(id)?.label ?? id : "");
  const rows: string[][] = [];
  for (const c of contractsFor(u, today)) {
    const head = [c.number, c.title, c.customer, label(c.target), c.handles, c.starts_on ?? "", c.ends_on ?? "", c.active ? "Yes" : "No", c.elig.state, c.elig.problems.join(" "),
      [...c.systems.map((s) => s.system), ...(c.hidden ? [`${c.hidden} not visible`] : [])].join("; ")];
    if (!c.subs.length) { rows.push([...head, "", "", "", "", "", "", "", "", "", "", "", "", ""]); continue; }
    for (const s of c.subs) rows.push([...head, s.name, s.cage, s.handles, label(s.st.required), s.required ? "Yes" : "No", label(s.status), s.conditional ? "Yes" : "No", s.status_date ?? "",
      s.uid, s.affirmed_on ?? "", s.verified_on ?? "", s.st.state, s.st.detail]);
  }
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported contracts and subcontractors", { details: { rows: rows.length } });
  return new Response(csv([...(banner ? [[banner]] : []), HEAD, ...rows, ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contracts_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
