import { loadSystem } from "@/lib/page";
import { STEPS, roleName } from "@/lib/rmf";
import { stepProgress, overallImpact, baselineName } from "@/lib/systems";
import { SystemNav } from "@/components/SystemNav";
import { Chip } from "@/components/ui";
import { daysUntil } from "@/lib/rmf";
import { revName } from "@/lib/rev";
import type { Metadata } from "next";
import { currentUser, canView } from "@/lib/auth";
import { getSystem } from "@/lib/systems";
import { unitPath } from "@/lib/orgs";
import { systemStandings } from "@/lib/frameworks";
import Link from "next/link";
import { enabledModules, MODULES } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
import { registration, isDod } from "@/lib/registration";
import { agencyChain } from "@/lib/agencies-core";
import { notApplicable } from "@/lib/system-nav-core";
import { get } from "@/lib/db";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const u = await currentUser();
  const sys = getSystem(Number((await params).id));
  if (!u || !sys || !canView(u, sys.id)) return { title: "System" };
  const name = sys.acronym || sys.name;
  return { title: { template: `%s · ${name} · RAMP`, default: name } };
}

export default async function SystemLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { sys, roles } = await loadSystem(params);
  const prog = stepProgress(sys.id);
  const impact = overallImpact(sys);
  const d = daysUntil(sys.ato_expiration);
  const fws = systemStandings(sys.id);
  const fwMet = fws.filter((r) => r.standing.tone === "ok").length;
  // Tabs of turned-off modules, and Accreditation when no program is on.
  const on = enabledModules();
  // Pages that don't apply to this system (DoD-only ones for a registered non-DoD system with nothing in them).
  const reg = registration(sys.id);
  const na = notApplicable({
    registered: !!reg.updated_at, dod: isDod(reg) || agencyChain(sys.supported_agency).includes("DoD"),
    ppsmEntries: get<{ n: number }>("SELECT COUNT(*) AS n FROM ppsm_entries WHERE system_id = ?", sys.id)?.n ?? 0, emassId: sys.emass_system_id ?? null,
  });
  const hidden = [...MODULES.filter((m) => !on.has(m.id)).flatMap((m) => m.tabs ?? []), ...(activePrograms().length ? [] : ["/accreditation"]), ...na];
  return (
    <>
      <div className="head">
        <div>
          <h1 className="sys-title">{sys.name}{sys.acronym && <span className="mut" style={{ fontWeight: 400 }}> ({sys.acronym})</span>}</h1>
          <div className="sub actions">
            {unitPath(sys.org_unit_id) && <><span>{unitPath(sys.org_unit_id)}</span>·</>}<span>{sys.system_type}</span>·<span>Impact <Chip v={impact ?? "Not categorized"} tone="" /></span>·<span>{revName(sys.control_rev)}</span>·<span>{baselineName(sys.baseline)}</span>·
            <span>Authorization <Chip v={d != null && d < 0 ? "Expired" : sys.ato_status} /></span>
            {fws.length > 0 && <><span>·</span><Link href={`/systems/${sys.id}/frameworks`} title={fws.map((r) => `${r.t.label}: ${r.standing.state}`).join("; ")}><Chip v={`Frameworks ${fwMet} of ${fws.length} met`} tone={fwMet === fws.length ? "ok" : fws.some((r) => r.standing.tone === "bad") ? "bad" : "warn"} /></Link></>}
            {!!sys.is_ccp && <Chip v="Common Control Provider" tone="info" />}
            {sys.disposed_at && <Chip v="Decommissioned" tone="bad" />}
          </div>
        </div>
        <div className="small mut" style={{ textAlign: "right" }}>Your roles: {roles.length ? roles.map(roleName).join(", ") : "Administrator (no system role)"}</div>
      </div>
      <SystemNav id={sys.id} current={sys.current_step} hidden={hidden} steps={STEPS.map((s) => ({ id: s.id, name: s.name, short: s.short, ...(prog[s.id] ?? { done: 0, total: 0 }) }))} />
      {children}
    </>
  );
}
