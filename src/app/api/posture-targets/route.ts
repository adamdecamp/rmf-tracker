import { currentUser, audit } from "@/lib/auth";
import { buildTargetsFile, canViewPosture } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** The targets set on Reported posture, as a file for the organizations this one oversees to import on Security metrics. */
export async function GET() {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  if (!canViewPosture(u)) return new Response("Not found", { status: 404 });
  let t;
  try { t = buildTargetsFile(u); } catch (e) { return new Response(e instanceof Error ? e.message : String(e), { status: 409 }); }
  audit(u, "Exported posture targets", { details: { targets: Object.keys(t.targets).length, sha256: t.sha256 } });
  const name = `posture-targets-${t.organization.replace(/[^A-Za-z0-9._-]+/g, "_")}-${t.issued_at.slice(0, 10)}.json`;
  return new Response(JSON.stringify(t, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
