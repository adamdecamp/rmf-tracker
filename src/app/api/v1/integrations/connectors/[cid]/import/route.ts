import { moduleGate } from "@/lib/modules";
import path from "node:path";
import { audit } from "@/lib/auth";
import { authenticate, json, badRequest } from "@/lib/api";
import { connector, assertCanImport } from "@/lib/integ";
import { importFiles, impl } from "@/lib/integ-connectors";

export const dynamic = "force-dynamic";

const MAX = 300 * 1024 * 1024;

/**
 * Push files into a file-import connector, for example a CI/CD pipeline sending SARIF or Trivy results after each build.
 * Send multipart/form-data with one or more "file" fields, or the raw file as the body with ?filename=. Add ?preview=1 to
 * parse without storing, and ?force=1 to re-import files already seen. Needs the import scope, and an editor or SCA role
 * on the connector's system (administrators for connectors without a system).
 */
export async function POST(req: Request, { params }: { params: Promise<{ cid: string }> }) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "import");
  if (c instanceof Response) return c;
  const cid = Number((await params).cid);
  const con = Number.isInteger(cid) ? connector(cid) : undefined;
  // A connector the caller can't import into is reported as missing, so its existence isn't revealed.
  try { if (!con) throw new Error(); assertCanImport(c.user, con); } catch { return json({ error: "No such connector, or you can't import into it." }, 404); }
  if (impl(con.impl)?.kind !== "file") return badRequest(new Error("This connector does not take files; API and built-in connectors sync on their own."));
  if (!con.enabled) return badRequest(new Error("This connector is disabled."));
  const q = new URL(req.url).searchParams;
  try {
    const files: { name: string; data: Buffer }[] = [];
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      for (const f of (await req.formData()).getAll("file")) if (f instanceof File && f.size) files.push({ name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) });
    } else {
      const name = q.get("filename") ?? "";
      if (!name) throw new Error("Give the file name in ?filename=, or send multipart/form-data.");
      if (Number(req.headers.get("content-length") ?? 0) > MAX) throw new Error("The upload is larger than 300 MB.");
      files.push({ name: path.basename(name), data: Buffer.from(await req.arrayBuffer()) });
    }
    if (!files.length) throw new Error("No file was sent.");
    if (files.reduce((a, f) => a + f.data.length, 0) > MAX) throw new Error("The upload is larger than 300 MB in total.");
    const preview = q.get("preview") === "1", force = q.get("force") === "1";
    const r = importFiles(c.user, con, files, { preview, force });
    const duplicate = !preview && !force && /already imported/.test(r.message ?? "");
    audit(c.user, preview ? "API: previewed connector import" : duplicate ? "API: connector import skipped (already imported)" : "API: imported into connector",
      { system: con.system_id ?? undefined, entity: "integ_connector", id: con.id, details: { via: c.via, files: files.map((f) => f.name), force: force || undefined } });
    return json({ connector: { id: con.id, name: con.name }, preview, duplicate, message: duplicate ? "These files were already imported by this connector; nothing changed. Add ?force=1 to import them again." : r.message ?? "Preview only: nothing was stored.", ...(preview ? { sample: r.preview } : {}) });
  } catch (e) {
    return badRequest(e);
  }
}
