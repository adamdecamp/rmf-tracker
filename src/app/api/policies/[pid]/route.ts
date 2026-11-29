import fs from "node:fs";
import path from "node:path";
import { UPLOAD_DIR } from "@/lib/db";
import { currentUser, audit } from "@/lib/auth";
import { policyDoc } from "@/lib/policies";

/** Organization policies apply to every system, so any signed-in user may download them. */
export async function GET(_req: Request, { params }: { params: Promise<{ pid: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const d = policyDoc(Number((await params).pid));
  if (!d || !d.stored_name || !d.filename) return new Response("Not found", { status: 404 });
  const file = path.join(UPLOAD_DIR, path.basename(d.stored_name));
  if (!fs.existsSync(file)) return new Response("File missing from storage", { status: 410 });
  audit(u, "Downloaded policy document", { entity: "policy_doc", id: d.id, details: { file: d.filename } });
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(d.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "X-Artifact-SHA256": d.sha256 ?? "",
      "Cache-Control": "private, no-store",
    },
  });
}
