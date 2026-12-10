import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv as toCsv } from "@/lib/oscal";
import { orgMetrics, snapshotsFor, snapshotData, csv } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/** The metrics as CSV, with the change since the chosen (or latest) snapshot. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const unit = Number(q.get("unit")) || null, fisma = q.get("fisma") === "1";
  const snaps = snapshotsFor(u, unit, fisma);
  const vs = snaps.find((x) => x.id === Number(q.get("vs"))) ?? snaps[0];
  const today = new Date().toISOString().slice(0, 10);
  const banner = getSetting("classification_banner") || "";
  audit(u, "Exported security metrics", { details: { unit, fisma } });
  const rows = csv(orgMetrics(u, unit, fisma), today, vs ? snapshotData(vs) : undefined);
  return new Response(toCsv([...(banner ? [[banner]] : []), ...rows.map((r) => r.map(String)), ...(banner ? [[banner]] : [])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="security_metrics_${today}.csv"`, "Cache-Control": "private, no-store" },
  });
}
