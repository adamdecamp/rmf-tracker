import { moduleGate } from "@/lib/modules";
import path from "node:path";
import { importScanUploads, MAX_UPLOAD, type Upload } from "@/lib/uploads";
import { authenticate, json, systemFor, notFound, badRequest } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Import ACAS / Nessus scans. Send multipart/form-data with one or more "file" fields, or the raw file as the body
 * with its name in ?filename= (.nessus, .zip or .csv). Needs a token with the import scope and an editor or SCA role on the system.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("scans");
  if (off) return off;
  const c = authenticate(req, "import");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  if (s.disposed_at) return badRequest(new Error("This system is decommissioned."));
  try {
    const files: Upload[] = [];
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      for (const f of (await req.formData()).getAll("file")) if (f instanceof File && f.size) files.push({ name: f.name, data: Buffer.from(await f.arrayBuffer()) });
    } else {
      const name = new URL(req.url).searchParams.get("filename") ?? "";
      if (!name) throw new Error("Give the file name in ?filename=, or send multipart/form-data.");
      if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD) throw new Error("The file is larger than 200 MB.");
      files.push({ name: path.basename(name), data: Buffer.from(await req.arrayBuffer()) });
    }
    const link = new URL(req.url).searchParams.get("link_components") === "1";
    const r = importScanUploads(c.user, s.id, files, link, c.via);
    return json({ message: r.message, results: r.results });
  } catch (e) {
    return badRequest(e);
  }
}
