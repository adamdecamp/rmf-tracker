import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { bannerCsv } from "@/lib/table-core";
import { exportTraining, IMPORT_TEMPLATE } from "@/lib/training";

export const dynamic = "force-dynamic";

/** Everyone's status on each required course, as CSV (AT-4 evidence); or, with ?template=1, an empty import template. Administrators only. */
export async function GET(req: Request) {
  const off = moduleGate("training");
  if (off) return off;
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const template = new URL(req.url).searchParams.get("template") === "1";
  if (!template) audit(u, "Exported training status");
  const body = bannerCsv(getSetting("classification_banner") || "", template ? IMPORT_TEMPLATE() : await exportTraining());
  const name = template ? "training_import_template.csv" : `training_status_${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
