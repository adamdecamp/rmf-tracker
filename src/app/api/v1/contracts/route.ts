import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { contractsFor } from "@/lib/contracts";

export const dynamic = "force-dynamic";

/**
 * The contracts the token's user can see: the CMMC status each requires, whether its linked systems make it eligible, and
 * each subcontractor's standing against the flow-down of 32 CFR 170.23. Systems the user can't see are counted, not named.
 */
export async function GET(req: Request) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const today = new Date().toISOString().slice(0, 10);
  const body = contractsFor(c.user, today).map((x) => ({
    id: x.id, number: x.number, title: x.title, customer: x.customer, required: x.target || null, handles: x.handles || null,
    starts_on: x.starts_on, ends_on: x.ends_on, active: x.active, cage_codes: x.cage_codes,
    eligibility: { state: x.elig.state, problems: x.elig.problems, warnings: x.elig.warnings },
    systems: x.systems.map((s) => ({ id: s.system_id, name: s.system, standing: s.standing?.state ?? null, valid_until: s.validUntil, affirmation_due: s.affirmDue, closeout_due: s.closeoutDue })),
    hidden_systems: x.hidden,
    subcontractors: x.subs.map((s) => ({
      id: s.id, name: s.name, cage: s.cage || null, handles: s.handles || null, required: s.st.required, required_set_for_subcontract: !!s.required,
      status: s.status || null, conditional: !!s.conditional, status_date: s.status_date, assessment_uid: s.uid || null, affirmed_on: s.affirmed_on, checked_in_sprs_on: s.verified_on,
      standing: s.st.state, detail: s.st.detail, valid_until: s.st.validUntil,
    })),
  }));
  audit(c.user, "API: read contracts", { details: { via: c.via, contracts: body.length } });
  return json(body);
}
