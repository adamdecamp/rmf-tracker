import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { visibleSystems } from "@/lib/portfolio";
import { systemIdsUnder } from "@/lib/orgs";
import { portfolioAccreditation, programSummaryJson, programById } from "@/lib/accred";

export const dynamic = "force-dynamic";

/** The programs that apply to every active system the token's user can see; ?program= one program, ?unit= an organization unit. */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const program = q.get("program") || null, unit = Number(q.get("unit")) || null, under = unit ? systemIdsUnder(unit) : null;
  if (program && !programById(program)) return json({ error: "No such program. Use fedramp, govramp, txramp, icd503 or jsig." }, 400);
  const systems = visibleSystems(c.user).filter((s) => !s.disposed_at && (!under || under.has(s.id)));
  const rows = portfolioAccreditation(systems).filter((r) => !program || r.st.program.id === program);
  audit(c.user, "API: read accreditation across systems", { details: { via: c.via, program, unit, rows: rows.length } });
  return json({ program, unit, programs: rows.map((r) => ({ system: { id: r.system.id, name: r.system.name, acronym: r.system.acronym }, ...programSummaryJson(r.st) })) });
}
