import Link from "next/link";
import { requireUser, hasRole } from "@/lib/auth";
import { all } from "@/lib/db";
import { findings, findingFilter, FINDING_STATUSES, SEVERITIES } from "@/lib/integ";
import { unitTree } from "@/lib/orgs";
import { profiles } from "@/lib/profiles";
import { Back, Chip, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { integPoamAction, integBulkAction } from "@/app/actions";
import { raisable } from "@/lib/integ-poam";
import { EDITOR_ROLES } from "@/lib/rmf";
import { INCIDENT_ROLES } from "@/lib/incidents";
import { openIncidents } from "@/lib/integ-incident";
import { EscalateForm } from "@/components/IntegEscalate";
import { BulkTriage } from "@/components/IntegBulk";
import { assignable } from "@/lib/assign";
import { IntegNav, SEV_TONE } from "@/components/IntegNav";

export const metadata = { title: "Integration findings" };
const TYPES: [string, string][] = [["", "All"], ["vulnerability", "Vulnerabilities"], ["configuration", "Configuration"], ["alert", "Alerts"], ["incident", "Incidents"]];

export default async function Findings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const ff = findingFilter(u, (k) => sp[k]);
  const f = { ...ff, type: ff.type ?? "", severity: ff.severity ?? "", status: ff.status ?? "", source: ff.source ?? "", q: ff.q ?? "", since: ff.since ?? "", until: ff.until ?? "", env: ff.env ?? "" };
  const rows = findings(u, ff);
  const envs = all<{ environment: string }>("SELECT DISTINCT environment FROM integ_assets ORDER BY environment").map((r) => r.environment);
  const owners = all<{ id: number; display_name: string }>("SELECT id, display_name FROM users WHERE active = 1 ORDER BY display_name");
  const tree = unitTree(), profs = profiles().filter((p) => p.status === "Active");
  const sources = all<{ product: string }>("SELECT DISTINCT product FROM integ_obs ORDER BY product").map((r) => r.product);
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["ok", "err"].includes(k))).toString();
  const link = (k: string, v: string) => { const p = new URLSearchParams(qs); if (v) p.set(k, v); else p.delete(k); return `/integrations/findings?${p}`; };
  // Selecting rows: on one system, for people who can change its findings. Alerts share the escalation form.
  const alertView = f.type === "alert" || f.type === "incident";
  const canAct = !!f.system && (u.is_admin || hasRole(u, f.system, [...EDITOR_ROLES, "SCA"]));
  const formId = alertView ? "esc" : "bulk";
  const people = canAct ? assignable(f.system!) : [];
  const here = `/integrations/findings?${qs}`;
  return (
    <>
      <IntegNav on="/findings" />
      <nav className="actions" aria-label="Record type" style={{ marginBottom: 10 }}>
        {TYPES.map(([k, l]) => <Link key={k} className={`btn sm${f.type === k ? " pri" : ""}`} href={link("type", k)} aria-current={f.type === k ? "page" : undefined}>{l}</Link>)}
        <a className="btn sm" href={`/api/integrations/findings${qs ? `?${qs}` : ""}`}>Download CSV</a>
      </nav>
      <div className="grid g4">
        <Kpi l="Shown" v={rows.length} h={rows.length === 500 ? "First 500; narrow the filters" : "Matching the filters"} />
        <Kpi l="Critical or high" v={rows.filter((r) => r.severity === "critical" || r.severity === "high").length} h="Normalized severity" />
        <Kpi l="Known exploited (KEV)" v={rows.filter((r) => r.kev).length} h="CVE in the CISA KEV catalog" />
        <Kpi l="Need review" v={rows.filter((r) => r.review).length} h="Uncertain asset match or narrative-report entry" />
      </div>
      <form method="get" className="card row noprint">
        {f.type && <input type="hidden" name="type" value={f.type} />}
        <label className="f">Contains<input name="q" defaultValue={f.q} placeholder="Title, CVE, STIG rule" /></label>
        <label className="f">Source<KeyedSelect name="source" defaultValue={f.source}><option value="">Any</option>{sources.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">System<KeyedSelect name="system" defaultValue={f.system ?? ""}><option value="">Any</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
        <label className="f">Severity<KeyedSelect name="severity" defaultValue={f.severity}><option value="">Any</option>{SEVERITIES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Status<KeyedSelect name="status" defaultValue={sp.status === "all" ? "all" : f.status}><option value="active">Open or fixed, pending verification</option><option value="all">All</option>{FINDING_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Owner<KeyedSelect name="owner" defaultValue={sp.owner ?? ""}><option value="">Anyone</option><option value="me">Me</option>{owners.filter((o) => o.id !== u.id).map((o) => <option key={o.id} value={o.id}>{o.display_name}</option>)}</KeyedSelect></label>
        {tree.length > 0 && <label className="f">Organization unit<KeyedSelect name="unit" defaultValue={sp.unit ?? ""}><option value="">All units</option>{tree.map((t) => <option key={t.id} value={t.id}>{"  ".repeat(t.depth)}{t.name}</option>)}</KeyedSelect></label>}
        {envs.length > 1 && <label className="f">Environment<KeyedSelect name="env" defaultValue={f.env}><option value="">Any</option>{envs.map((e) => <option key={e}>{e}</option>)}</KeyedSelect></label>}
        {profs.length > 0 && <label className="f">Framework profile<KeyedSelect name="profile" defaultValue={sp.profile ?? ""}><option value="">Any</option>{profs.map((p) => <option key={p.id} value={p.id}>{p.title} {p.edition}</option>)}</KeyedSelect></label>}
        <label className="f">Seen since<input type="date" name="since" defaultValue={f.since} /></label>
        <label className="f">Seen until<input type="date" name="until" defaultValue={f.until} /></label>
        {sp.asset && <input type="hidden" name="asset" value={sp.asset} />}{sp.identity && <input type="hidden" name="identity" value={sp.identity} />}{sp.control && <input type="hidden" name="control" value={sp.control} />}
        <button className="auto" style={{ marginBottom: 10 }}>Filter</button>
      </form>
      {(() => {
        // Alerts and incidents on one system: pick rows with the checkboxes, then escalate them together.
        if (!f.system || (f.type !== "alert" && f.type !== "incident") || !(u.is_admin || hasRole(u, f.system, [...INCIDENT_ROLES]))) return null;
        return (
          <section className="card" aria-labelledby="h-esc">
            <h2 id="h-esc">Selected {f.type}s: escalate to an incident (IR-4, IR-6), or decide</h2>
            <EscalateForm systemId={f.system} back={here} formId="esc" open={openIncidents(f.system)} bulk>
              {canAct && <BulkTriage people={people} poam={false} />}
            </EscalateForm>
          </section>
        );
      })()}
      {f.system && f.type !== "alert" && f.type !== "incident" && (u.is_admin || hasRole(u, f.system, [...EDITOR_ROLES, "SCA"])) && (() => {
        const ready = raisable(f.system, {});
        const back = `/integrations/findings?system=${f.system}`;
        return (
          <section className="card" aria-labelledby="h-poam">
            <h2 id="h-poam">POA&amp;M for this system</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Each vulnerability or configuration finding becomes its own POA&amp;M item (SI-2 or CM-6), linked both ways and carrying its asset, sources, CVEs, KEV date and risk reasons. Linked items are refreshed rather than duplicated; an active exception is noted on the item as a requested risk acceptance for the AO to decide. Alerts and incidents go to incident response instead. {ready.length} finding(s) have no live item yet.</p>
            <div className="actions">
              <form action={integPoamAction} className="actions"><Back to={back} /><Hidden name="op" value="bulk" /><Hidden name="system_id" value={f.system} />
                <label className="small">Type <KeyedSelect name="type" defaultValue=""><option value="">Vulnerabilities and configuration</option><option value="vulnerability">Vulnerabilities</option><option value="configuration">Configuration</option></KeyedSelect></label>
                <label className="small">At least <KeyedSelect name="min" defaultValue="medium">{(["critical", "high", "medium", "low", "info"] as const).map((x) => <option key={x} value={x}>{x}</option>)}</KeyedSelect></label>
                <button className="pri sm">Raise POA&amp;M items</button>
              </form>
              {(u.is_admin || hasRole(u, f.system, ["ISSM", "ISSO", "SO"])) && <form action={integPoamAction}><Back to={back} /><Hidden name="op" value="complete" /><Hidden name="system_id" value={f.system} /><button className="sm">Complete items for verified findings</button></form>}
            </div>
          </section>
        );
      })()}
      {canAct && !alertView && (
        <form id="bulk" action={integBulkAction} className="card" aria-labelledby="h-bulk">
          <Back to={here} /><Hidden name="system_id" value={f.system!} />
          <h2 id="h-bulk" style={{ marginBottom: 0 }}>Act on selected findings</h2>
          <BulkTriage people={people} poam />
        </form>
      )}
      <div className="card tight">
        <table>
          <thead><tr>{canAct && <th scope="col"><span className="sr-only">Select</span></th>}<th scope="col">Finding</th><th scope="col">Asset / system</th><th scope="col">Severity</th><th scope="col" className="num">Risk</th><th scope="col">Status</th><th scope="col">Sources</th><th scope="col">Due</th><th scope="col">Last seen</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              {canAct && <td><input type="checkbox" form={formId} name="finding_id" value={r.id} aria-label={`Select ${r.title}`} /></td>}
              <td><Link href={`/integrations/findings/${r.id}`}>{r.title}</Link><div className="small mut">{r.type}{JSON.parse(r.cves).length ? ` · ${(JSON.parse(r.cves) as string[]).slice(0, 3).join(" ")}` : ""}{r.stig_rule ? ` · ${r.stig_rule}` : ""}{r.kev ? " · KEV" : ""}{r.review ? " · needs review" : ""}</div></td>
              <td className="small">{r.asset_id ? <Link href={`/integrations/assets/${r.asset_id}`}>{r.asset}</Link> : "—"}<div className="mut">{r.system ?? "No system"}</div></td>
              <td>{r.severity ? <Chip v={r.severity} tone={SEV_TONE[r.severity]} /> : <span className="small mut">unknown</span>}</td>
              <td className="num">{r.risk ?? "—"}</td>
              <td><Chip v={r.status} tone={r.status === "Open" ? "warn" : r.status === "Closed - verified" || r.status === "Not a finding" ? "ok" : r.status === "Fixed - pending verification" ? "info" : ""} />{r.owner && <div className="small mut">{r.owner}</div>}{r.incident_id && r.system_id ? <div className="small"><Link href={`/systems/${r.system_id}/incidents/${r.incident_id}`}>Incident #{r.incident_id}</Link></div> : null}{r.poam_id && r.system_id ? <div className="small"><Link href={`/systems/${r.system_id}/poam/${r.poam_id}`}>POA&amp;M #{r.poam_id}</Link> <span className="mut">{r.poam_status}</span></div> : null}</td>
              <td className="small">{r.sources}<div className="mut">{r.obs} observation(s)</div></td>
              <td className="small nowrap" style={{ color: r.due_date && r.status === "Open" && r.due_date < new Date().toISOString().slice(0, 10) ? "var(--bad)" : undefined }}>{r.due_date ?? "—"}</td>
              <td className="small nowrap">{(r.last_seen ?? r.first_seen).slice(0, 10)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length && <div className="empty">No findings match. If you expected some, check connector coverage on the Overview.</div>}
      </div>
    </>
  );
}
