import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { orgFrameworkRows } from "@/lib/compliance";

export const dynamic = "force-dynamic";

/** Every framework each system the token's owner can see must meet, with where it stands. ?unit= limits to an organization unit. */
export async function GET(req: Request) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const today = new Date().toISOString().slice(0, 10);
  const rows = orgFrameworkRows(c.user, Number(new URL(req.url).searchParams.get("unit")) || null, today);
  audit(c.user, "API: read required frameworks", { details: { via: c.via, rows: rows.length } });
  return json({
    as_of: today,
    requirements: rows.map((r) => ({
      system: { id: r.system_id, name: r.system, acronym: r.acronym }, framework: r.target, label: r.label, basis: r.basis,
      standing: r.standing.state, detail: r.standing.detail, assessment_id: r.standing.via?.id ?? null,
      valid_until: r.valid_until, closeout_due: r.closeout_due, affirmation_due: r.affirm_due,
      ssp: r.plan, scoping_gaps: r.scope_gaps, service_provider_issues: r.esp_issues,
    })),
  });
}
