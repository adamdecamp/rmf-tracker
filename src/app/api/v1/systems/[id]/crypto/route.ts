import { moduleGate } from "@/lib/modules";
import path from "node:path";
import { audit, hasRole } from "@/lib/auth";
import { authenticate, json, systemFor, notFound, badRequest } from "@/lib/api";
import { cryptoPicture, importCrypto } from "@/lib/crypto";
import { EDITOR_ROLES } from "@/lib/rmf";
import { screenFiles } from "@/lib/handling";

export const dynamic = "force-dynamic";

/** A system's cryptographic inventory: each use with its checks and quantum exposure, the summary, and the SC-13 suggestion. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("crypto");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = cryptoPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    summary: p.summary,
    sc13: p.result,
    items: p.list.map((x) => {
      const k = p.check.get(x.id)!;
      return {
        id: x.id, name: x.name, use: x.use, status: x.status, protects_cui: !!x.protects_cui, component: x.component_name, algorithms: x.algorithms,
        quantum: k.quantum, quantum_recorded: x.quantum || null, legacy: k.legacy, module: x.module, vendor: x.vendor, validation: x.validation || "Unknown",
        cmvp_cert: x.cmvp_cert || null, cert_status: x.cert_status || null, sunset_date: x.sunset_date, pq_plan: x.pq_plan, pq_target: x.pq_target,
        issues: k.issues, warnings: k.warnings, notes: x.notes, updated_at: x.updated_at,
      };
    }),
  };
  audit(c.user, "API: read cryptographic inventory", { system: s.id, details: { via: c.via } });
  return json(body);
}

/**
 * Import cryptographic uses: send multipart/form-data with a "file" field, or the CSV itself as the body with its name in
 * ?filename=. The columns are the ones GET and the page's export write; names already listed are skipped. Needs a token with
 * the import scope and an editor role on the system.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("crypto");
  if (off) return off;
  const c = authenticate(req, "import");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  try {
    if (s.disposed_at) throw new Error("This system is decommissioned.");
    if (!hasRole(c.user, s.id, EDITOR_ROLES)) throw new Error(`You need one of these roles on this system to import its cryptographic inventory: ${EDITOR_ROLES.join(", ")}.`);
    let file: { name: string; data: Buffer } | null = null;
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const f = (await req.formData()).get("file");
      if (f instanceof File && f.size) file = { name: f.name, data: Buffer.from(await f.arrayBuffer()) };
    } else {
      const name = new URL(req.url).searchParams.get("filename") ?? "crypto.csv";
      file = { name: path.basename(name), data: Buffer.from(await req.arrayBuffer()) };
    }
    if (!file || !file.data.length) throw new Error("Send the file as multipart/form-data, or as the request body.");
    if (file.data.length > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    screenFiles(c.user, { name: "Cryptography API", system_id: s.id }, [file]);
    const r = importCrypto(c.user, s.id, file, c.via);
    return json({ added: r.added, skipped: r.skipped, errors: r.errors, notes: r.notes });
  } catch (e) {
    return badRequest(e);
  }
}
