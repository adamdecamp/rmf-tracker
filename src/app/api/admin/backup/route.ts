import crypto from "node:crypto";
import { currentUser, audit } from "@/lib/auth";
import { backupDownload } from "@/lib/backup";

export const dynamic = "force-dynamic";

/** Download a fresh, verified backup (administrators only): encrypted .rmfbak when a backup passphrase is set, else a ZIP. */
export async function GET() {
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  try {
    const { filename, data, encrypted } = backupDownload();
    const sha = crypto.createHash("sha256").update(data).digest("hex");
    audit(u, "Downloaded backup", { details: { filename, encrypted, bytes: data.length, sha256: sha } });
    return new Response(new Uint8Array(data), { headers: { "Content-Type": encrypted ? "application/octet-stream" : "application/zip", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Backup-SHA256": sha } });
  } catch (e) {
    audit(u, "Backup download failed", { details: { error: e instanceof Error ? e.message : String(e) } });
    return new Response(`Backup failed: ${e instanceof Error ? e.message : e}`, { status: 500 });
  }
}
