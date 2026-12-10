import fs from "node:fs";
import path from "node:path";
import { get, UPLOAD_DIR } from "@/lib/db";
import { signedInUser, audit } from "@/lib/auth";
import { assignedAssessment, evidenceIds } from "@/lib/c3pao";

export const dynamic = "force-dynamic";

/** An evidence artifact, for the external assessor assigned to the assessment it is linked to (and only that one). */
export async function GET(_req: Request, { params }: { params: Promise<{ aid: string; art: string }> }) {
  const u = await signedInUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const p = await params;
  const a = assignedAssessment(u, Number(p.aid));
  const id = Number(p.art);
  if (!a || !evidenceIds(a).has(id)) return new Response("Not found", { status: 404 });
  const x = get<{ system_id: number; stored_name: string; filename: string; sha256: string }>("SELECT system_id, stored_name, filename, sha256 FROM artifacts WHERE id = ? AND system_id = ?", id, a.system_id);
  if (!x) return new Response("Not found", { status: 404 });
  const file = path.join(UPLOAD_DIR, path.basename(x.stored_name));
  if (!fs.existsSync(file)) return new Response("File missing from storage", { status: 410 });
  audit(u, "Assessor downloaded evidence", { system: a.system_id, entity: "artifact", id, details: { file: x.filename, assessment: a.id } });
  // Always download (never render inline) so uploaded HTML or SVG cannot run in the app's origin.
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(x.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "X-Artifact-SHA256": x.sha256,
      "Cache-Control": "private, no-store",
    },
  });
}
