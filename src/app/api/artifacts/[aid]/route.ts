import fs from "node:fs";
import path from "node:path";
import { get, UPLOAD_DIR } from "@/lib/db";
import { currentUser, canView, audit } from "@/lib/auth";

export async function GET(_req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { aid } = await params;
  const a = get<{ system_id: number; stored_name: string; filename: string; mime: string; sha256: string }>("SELECT * FROM artifacts WHERE id = ?", Number(aid));
  if (!a || !canView(u, a.system_id)) return new Response("Not found", { status: 404 });
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return new Response("File missing from storage", { status: 410 });
  audit(u, "Downloaded artifact", { system: a.system_id, entity: "artifact", id: aid, details: { file: a.filename } });
  // Always download (never render inline) so uploaded HTML or SVG cannot run in the app's origin.
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "X-Artifact-SHA256": a.sha256,
      "Cache-Control": "private, no-store",
    },
  });
}
