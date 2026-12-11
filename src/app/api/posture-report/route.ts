import { currentUser, audit } from "@/lib/auth";
import { buildPostureReport, recordSent } from "@/lib/posture-report";
import { fromOtherSite } from "@/lib/fetch-site-core";

export const dynamic = "force-dynamic";

/** This organization's posture report as a file to send to the organization it answers to (?unit=, ?fisma=1, ?systems=1, ?directives=1, ?include=1 to pass on reports received). */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const unitId = Number(q.get("unit")) || null;
  const r = buildPostureReport(u, { unit: unitId, fismaOnly: q.get("fisma") === "1", systems: q.get("systems") === "1", directives: q.get("directives") === "1", includeReceived: q.get("include") === "1" });
  // "Last sent" is the baseline for the changes shown before the next report. Not when a link on another site opened this:
  // that would move the baseline without anyone here sending a report.
  const record = !fromOtherSite(req.headers);
  audit(u, "Exported posture report", { details: { unit: r.unit, fisma_only: r.fisma_only, systems: !!r.systems, directives: r.directives?.length, passed_on: r.includes?.length, sha256: r.sha256, ...(record ? {} : { recorded: false, from: "another site" }) } });
  if (record) recordSent(u, r, unitId, "file");
  const name = `posture-${r.organization.replace(/[^A-Za-z0-9._-]+/g, "_")}${r.unit ? `-${r.unit.replace(/[^A-Za-z0-9._-]+/g, "_")}` : ""}-${r.as_of.slice(0, 10)}.json`;
  return new Response(JSON.stringify(r, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
