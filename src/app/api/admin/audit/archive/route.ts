import path from "node:path";
import { currentUser, audit } from "@/lib/auth";
import { archiveById, readArchive } from "@/lib/audit-archive";

export const dynamic = "force-dynamic";

/** Download one audit archive (administrators only). Refused if the file no longer matches the SHA-256 recorded when it was written. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const a = archiveById(Number(new URL(req.url).searchParams.get("id")));
  if (!a) return new Response("No such archive.", { status: 404 });
  const r = readArchive(a);
  if (!r.ok || !r.data) {
    audit(u, "Audit archive download refused", { details: { archive: a.id, file: a.file, problem: r.problem } });
    return new Response(`Archive ${path.basename(a.file)} cannot be served: ${r.problem}`, { status: 409 });
  }
  audit(u, "Downloaded audit archive", { details: { archive: a.id, file: path.basename(a.file), sha256: a.sha256, entries: a.entries } });
  return new Response(new Uint8Array(r.data), { headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="${path.basename(a.file)}"`, "Cache-Control": "private, no-store", "X-Archive-SHA256": a.sha256 } });
}
