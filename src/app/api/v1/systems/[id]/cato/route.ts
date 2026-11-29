import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { catoPicture } from "@/lib/cato";

export const dynamic = "force-dynamic";

/** Indicators toward continuous authorization (cATO), grouped by the three competencies, with a summary. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = catoPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    note: "Indicators from this system's records toward the three competencies of the DoD CIO cATO memorandum (February 2022). They are not the AO's determination.",
    summary: { pass: p.summary.pass, warn: p.summary.warn, fail: p.summary.fail, not_applicable: p.summary.na, areas: p.summary.areas.map((a) => ({ area: a.area, pass: a.pass, of: a.of, fail: a.fail })) },
    indicators: p.checks.map((x) => ({ area: x.area, id: x.id, title: x.title, basis: x.cite, status: x.status === "na" ? "not_applicable" : x.status, detail: x.detail, path: `/systems/${s.id}/${x.path}` })),
  };
  audit(c.user, "API: read cATO indicators", { system: s.id, details: { via: c.via } });
  return json(body);
}
