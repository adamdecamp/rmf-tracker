import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { assessmentById } from "@/lib/profile-assess";
import { resultsXlsx } from "@/lib/profile-package";
import { XLSX_TYPE } from "@/lib/xlsx";

/** The assessment's results as an Excel workbook (text cells, so identifiers and dates keep their form), to edit and import back. */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const a = assessmentById(u, Number((await params).aid));
  if (!a) return new Response("Not found", { status: 404 });
  const r = resultsXlsx(u, a);
  audit(u, "Exported profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { rows: r.rows, format: "xlsx" } });
  const name = `${a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60)}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(new Uint8Array(r.body), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
