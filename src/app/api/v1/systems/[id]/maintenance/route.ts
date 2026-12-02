import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { maintenancePicture, checkMaintenance, mayWorkAlone, rosterState } from "@/lib/maintenance";

export const dynamic = "force-dynamic";

/** A system's maintenance log, newest first, with each record's checks and the summary. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("inventory");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = maintenancePicture(s.id);
  const m = p.summary;
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    summary: {
      total: m.total, last_year: m.lastYear, attention: m.attention, nonlocal: m.nonlocal, offsite: m.offsite, no_mfa: m.noMfa, open_session: m.openSession,
      unescorted: m.unescorted, unapproved: m.unapproved, offsite_media: m.offsiteMedia, unscanned: m.unscanned, unchecked: m.unchecked, last: m.last,
    },
    records: p.list.map((r) => {
      const remote = r.mode === "Nonlocal (remote)";
      return {
        id: r.id, performed_on: r.performed_on, kind: r.kind, mode: r.mode, component: r.component_name, description: r.description,
        performed_by: r.performed_by || null, organization: r.organization || null, authorized: mayWorkAlone(r, p.roster), escort: r.escort || null, approved_by: r.approved_by || null,
        tools: r.tools || null, diagnostic_media: r.diag_media || null, mfa: remote ? !!r.mfa : null, session_ended: remote ? !!r.session_ended : null,
        removed: r.removed || null, offsite_media: r.offsite_media || null, sanitization_id: r.sanitization_id, checked_by: r.checked_by || null, checked_on: r.checked_on,
        work_order: r.artifact_id ? { id: r.artifact_id, title: r.artifact_title } : null, attention: checkMaintenance(r, p.roster), notes: r.notes,
      };
    }),
    personnel: p.roster.map((e) => ({ id: e.id, name: e.name || null, organization: e.organization || null, access: e.access || null, unescorted: !!e.unescorted, authorized_until: e.authorized_until, state: rosterState(e, p.today), notes: e.notes })),
  };
  audit(c.user, "API: read maintenance log", { system: s.id, details: { via: c.via } });
  return json(body);
}
