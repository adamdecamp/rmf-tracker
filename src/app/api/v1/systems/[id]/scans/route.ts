import { moduleGate } from "@/lib/modules";
import { importScanUploads, type Upload } from "@/lib/uploads";
import { uploadedFiles } from "@/lib/api-body";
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
    // The whole request, like the page's upload form (250 MB); each file is still held to 200 MB.
    const files: Upload[] = await uploadedFiles(req, 250 * 1024 * 1024);
    const link = new URL(req.url).searchParams.get("link_components") === "1";
    const r = importScanUploads(c.user, s.id, files, link, c.via);
    return json({ message: r.message, results: r.results });
  } catch (e) {
    return badRequest(e);
  }
}
