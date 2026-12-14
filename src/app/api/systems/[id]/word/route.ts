import { currentUser, canView, audit } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { getSetting } from "@/lib/db";
import { zip } from "@/lib/zip";
import { readCapped } from "@/lib/api-body";
import { parseWordDoc, docxFiles, wordPage, wordFileName, WORD_TYPE } from "@/lib/docx-core";

export const dynamic = "force-dynamic";
const MAX_BYTES = 40 * 1024 * 1024;

/**
 * A Word copy of one of a system's printable reports. The browser sends the report as the person sees it, reduced to
 * headings, paragraphs and tables; this checks who is asking and what was sent, adds the classification marking to
 * every page, and returns the .docx. Same origin only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const no = (status: number, message: string) => Response.json({ ok: false, message }, { status, headers: { "Cache-Control": "no-store" } });
  if (!sameOrigin(req)) return no(403, "Cross-origin request refused.");
  const u = await currentUser();
  if (!u) return no(401, "Sign in again to continue.");
  const s = getSystem(Number((await params).id));
  if (!s || !canView(u, s.id)) return no(404, "Not found.");
  // Read up to the cap and no further, with or without a Content-Length, so a request can't fill the server's memory.
  let text: string;
  try { text = (await readCapped(req, MAX_BYTES)).toString("utf8"); } catch { return no(413, "The report is too long to export as Word. Filter it, or print it to PDF."); }
  let raw: { page?: unknown } & Record<string, unknown>;
  try { raw = JSON.parse(text); } catch { return no(400, "The report could not be read for export."); }
  const page = wordPage(typeof raw?.page === "string" ? raw.page : "");
  if (!page || page.systemId !== s.id) return no(400, "This page can't be exported as Word.");
  const r = parseWordDoc(raw);
  if (r.problem !== null) return no(400, r.problem);
  const when = new Date();
  const body = zip(docxFiles(r.doc, { marking: getSetting("classification_banner") || "", when, author: getSetting("org_name") || "RAMP", landscape: page.doc === "poam" }), when);
  audit(u, `Exported ${page.doc} as Word`, { system: s.id, details: { report: r.doc.title } });
  return new Response(new Uint8Array(body), { headers: { "Content-Type": WORD_TYPE, "Content-Disposition": `attachment; filename="${wordFileName(s.acronym || s.name, page.doc, when)}"`, "Cache-Control": "private, no-store" } });
}

function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("host");
  return origin === new URL(req.url).origin || (!!host && (origin === `https://${host}` || origin === `http://${host}`));
}
