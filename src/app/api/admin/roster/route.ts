import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { exportRoster } from "@/lib/roster";

export const dynamic = "force-dynamic";

/** Every account and its directly assigned roles, in the columns the roster import reads (administrators only). */
export async function GET() {
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported account roster");
  // The banner goes above the header only; the import skips rows above the header.
  const body = (banner ? `${/[",\n]/.test(banner) ? `"${banner.replace(/"/g, '""')}"` : banner}\r\n` : "") + exportRoster();
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="account_roster_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
