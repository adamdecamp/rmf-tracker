import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { diagram } from "@/lib/boundary-diagram";
import { toSvg } from "@/lib/boundary-diagram-core";

export const dynamic = "force-dynamic";

/** The authorization boundary and data flow diagram as an SVG file, for the SSP or a drawing tool. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const s = getSystem(Number((await params).id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const sc = await diagram(s.id);
  if (!sc) return new Response("Not found", { status: 404 });
  audit(u, "Downloaded the boundary diagram", { system: s.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_boundary_${new Date().toISOString().slice(0, 10)}.svg`;
  return new Response(toSvg(sc), { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}
