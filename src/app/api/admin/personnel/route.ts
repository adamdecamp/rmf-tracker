import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { bannerCsv } from "@/lib/table-core";
import { exportPersonnel } from "@/lib/personnel";

export const dynamic = "force-dynamic";

/** Every account's personnel security record, in the columns the import reads (administrators only: the records are PII). */
export async function GET() {
  const off = moduleGate("personnel");
  if (off) return off;
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported personnel security records");
  // The banner goes above the header only; the import skips rows above the header.
  const body = bannerCsv(banner, exportPersonnel());
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="personnel_security_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
