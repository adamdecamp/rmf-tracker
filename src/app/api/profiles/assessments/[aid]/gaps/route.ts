import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { bannerCsv } from "@/lib/table-core";
import { assessmentById } from "@/lib/profile-assess";
import { gapsCsv } from "@/lib/profile-package";

/** The assessment's gap analysis as CSV. */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const a = assessmentById(u, Number((await params).aid));
  if (!a) return new Response("Not found", { status: 404 });
  const r = gapsCsv(u, a);
  audit(u, "Exported profile assessment gaps", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { rows: r.rows } });
  const name = `${a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60)}_gaps_${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(bannerCsv(getSetting("classification_banner") || "", r.text), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
