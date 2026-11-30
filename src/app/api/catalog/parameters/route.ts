import { currentUser } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { catalogParams, orgParams } from "@/lib/params";
import type { Rev } from "@/lib/rev";

import { bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
export const dynamic = "force-dynamic";

/** Every SP 800-53 parameter of one revision with the organization's value, as CSV in the shape the import reads. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const rev: Rev = new URL(req.url).searchParams.get("rev") === "rev4" ? "rev4" : "rev5";
  const org = orgParams(rev);
  const rows = catalogParams(rev).flatMap((c) => c.params.map((p) => { const v = org.get(p.id); return [c.label, p.id, p.guideline ?? p.label, v?.value ?? "", v?.source ?? "", v?.updated_at?.slice(0, 10) ?? ""]; }));
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([["Control", "Parameter", "Description", "Value", "Source", "Updated"], ...rows])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sp800-53_${rev}_parameter_values_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
