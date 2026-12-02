import { moduleGate } from "@/lib/modules";
import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { emassPoamWorkbook, emassTestWorkbook, BRANCHES, type Branch } from "@/lib/emass";
import { XLSX_TYPE } from "@/lib/xlsx";

export async function GET(req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const off = moduleGate("emass");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, kind } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const branch = (q.get("branch") ?? "navy") as Branch;
  if (!(branch in BRANCHES)) return new Response("Unknown layout", { status: 400 });
  const aid = Number(q.get("assessment")) || undefined;
  const body = kind === "poam.xlsx" ? emassPoamWorkbook(s, branch) : kind === "test-results.xlsx" ? emassTestWorkbook(s, aid) : null;
  if (!body) return new Response("Not found", { status: 404 });
  audit(u, `Exported eMASS ${kind}`, { system: s.id, details: { branch, assessment: aid ?? null } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_eMASS_${kind}`;
  return new Response(new Uint8Array(body), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
