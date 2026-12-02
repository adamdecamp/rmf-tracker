import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { reviewRules } from "@/lib/profile-assess";

export const dynamic = "force-dynamic";

/** The assessment completion rule for organization-wide assessments and each system the token owner can see. */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  return json({
    rules: reviewRules(c.user).map((r) => ({ kind: r.kind, system_id: r.system_id, unit_id: r.unit_id, scope: r.scope, rule: r.rule, set_at: r.own ? r.kind.toLowerCase() : r.from })),
    note: "two-person: submitted, then approved by someone else who may assess it; single: completing finalizes it. A system follows its own choice, else its nearest business unit's, else the organization's; unset everywhere means two-person.",
  });
}
