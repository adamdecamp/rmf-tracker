import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { csvExport } from "@/lib/exports";
import { enabledModules, linkOff } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
import type { ZtMode } from "@/lib/zt";

import { bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
export async function GET(req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, file } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  if (linkOff(`/export/${file}`, enabledModules()) || (file === "accreditation.csv" && !activePrograms().length)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const mode = (["standard", "strict", "threshold"].includes(q.get("mode") ?? "") ? q.get("mode") : "standard") as ZtMode;
  const body = csvExport(s, file, { mode, t: Number(q.get("t")) || 80 });
  if (body == null) return new Response("Not found", { status: 404 });
  audit(u, `Exported ${file}`, { system: s.id });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${file}`;
  return new Response(bannerCsv(getSetting("classification_banner") || "", body), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
