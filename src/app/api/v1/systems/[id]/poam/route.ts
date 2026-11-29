import { all } from "@/lib/db";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";

export const dynamic = "force-dynamic";

/** A system's POA&M items with their milestones. ?status=open limits to Open and Ongoing items. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const open = new URL(req.url).searchParams.get("status") === "open";
  const items = all<Record<string, unknown>>(`SELECT id, control_id, weakness, description, source, severity, likelihood, impact, status, poc, resources, scheduled_completion, completed_at, remediation_plan, risk_acceptance, created_at, updated_at
    FROM poam_items WHERE system_id = ?${open ? " AND status IN ('Open','Ongoing')" : ""} ORDER BY id`, s.id);
  const ms = all<{ poam_id: number; description: string; due_date: string | null; status: string; completed_at: string | null }>("SELECT m.poam_id, m.description, m.due_date, m.status, m.completed_at FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ? ORDER BY m.due_date", s.id);
  audit(c.user, "API: read POA&M", { system: s.id, details: { via: c.via, items: items.length } });
  return json({ system: { id: s.id, name: s.name, acronym: s.acronym }, items: items.map((p) => ({ ...p, milestones: ms.filter((m) => m.poam_id === p.id).map(({ poam_id: _x, ...m }) => m) })) });
}
