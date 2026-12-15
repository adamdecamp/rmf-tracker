import { currentUser, canView } from "@/lib/auth";
import { draftStatement, aiReady, DRAFT_MAX } from "@/lib/ai-draft";
import { readCapped } from "@/lib/api-body";
import { isRecord, strField } from "@/lib/guards-core";

export const dynamic = "force-dynamic";

/**
 * A draft implementation statement from the model server the administrator set up, returned to the control page for the
 * person to read and fix; nothing is saved. Same origin only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const no = (status: number, message: string) => Response.json({ ok: false, message }, { status, headers: { "Cache-Control": "no-store" } });
  if (!sameOrigin(req)) return no(403, "Cross-origin request refused.");
  const u = await currentUser();
  if (!u) return no(401, "Sign in again to continue.");
  const p = await params, id = Number(p.id), cid = decodeURIComponent(p.cid);
  if (!Number.isInteger(id) || !canView(u, id)) return no(404, "Not found.");
  if (!aiReady()) return no(409, "Drafting with a model server is not turned on.");
  let current = "";
  try {
    let raw: string;
    // Read up to the cap and no further, so a request without a Content-Length can't fill the server's memory.
    try { raw = (await readCapped(req, DRAFT_MAX * 4 * 4)).toString("utf8"); } catch { return no(413, "The statement in the box is too long to send for a draft."); }
    if (raw.length > DRAFT_MAX * 4) return no(413, "The statement in the box is too long to send for a draft.");
    const body: unknown = JSON.parse(raw || "{}");
    if (!isRecord(body)) return no(400, "The request could not be read.");
    current = strField(body, "current") ?? "";
  } catch { return no(400, "The request could not be read."); }
  try {
    const r = await draftStatement(u, id, cid, current);
    return Response.json({ ok: true, text: r.text, model: r.model }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return no(422, e instanceof Error ? e.message : "The draft could not be made.");
  }
}

function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("host");
  return origin === new URL(req.url).origin || (!!host && (origin === `https://${host}` || origin === `http://${host}`));
}
