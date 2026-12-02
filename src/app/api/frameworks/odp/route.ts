import { moduleGate } from "@/lib/modules";
import { currentUser } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { allOdps, orgOdps } from "@/lib/ssp171";
import { odpShort, odpLabel } from "@/lib/ssp171-core";

import { bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
export const dynamic = "force-dynamic";

/** The organization's values for every SP 800-171 Rev 3 parameter, as CSV in the shape the import reads. */
export async function GET() {
  const off = moduleGate("frameworks");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const org = orgOdps();
  const rows = allOdps().map((o) => { const v = org.get(o.id); return [odpShort(o.id), o.req, odpLabel(o.text), v?.value ?? "", v?.source ?? "", v?.updated_at?.slice(0, 10) ?? ""]; });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([["ODP", "Requirement", "Parameter", "Value", "Source", "Updated"], ...rows])), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sp800-171r3_parameter_values_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
