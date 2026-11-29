import { currentUser, canView } from "@/lib/auth";
import { get } from "@/lib/db";
import { workbook } from "@/lib/assess-workbook";
import { XLSX_TYPE } from "@/lib/xlsx";

/** The offline assessment workbook for one assessment. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id, aid } = await params;
  const a = get<{ id: number }>("SELECT id FROM assessments WHERE id = ? AND system_id = ?", Number(aid), Number(id));
  if (!a || !canView(u, Number(id))) return new Response("Not found", { status: 404 });
  const { body, name } = workbook(u, a.id);
  return new Response(new Uint8Array(body), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
