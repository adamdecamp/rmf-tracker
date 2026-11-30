import { authenticate, json } from "@/lib/api";
import { reviewRules } from "@/lib/profile-assess";

export const dynamic = "force-dynamic";

/** The assessment completion rule for organization-wide assessments and each system the token owner can see. */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  return json({
    rules: reviewRules(c.user).map((r) => ({ system_id: r.system_id, scope: r.scope, rule: r.rule })),
    note: "two-person: submitted, then approved by someone else who may assess it; single: completing finalizes it. Unset means two-person.",
  });
}
