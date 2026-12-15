import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { finding, observations } from "@/lib/integ";
import { ownerChoices } from "@/lib/assign";
import { integFindingAction, integPoamAction } from "@/app/actions";
import { poamBlocker } from "@/lib/integ-poam-core";
import { escalateBlocker, INCIDENT_TYPES } from "@/lib/integ-incident-core";
import { draftFor, openIncidents } from "@/lib/integ-incident";
import { EscalateForm } from "@/components/IntegEscalate";
import { hasRole } from "@/lib/auth";
import { INCIDENT_ROLES } from "@/lib/incidents";
import { get } from "@/lib/db";
import { kevMap } from "@/lib/kev";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { IntegNav, SEV_TONE } from "@/components/IntegNav";

import { tiForCves } from "@/lib/ti";
import { linksForFinding } from "@/lib/lib-findings";
import { libControls } from "@/lib/profiles";
import { libControlAction } from "@/app/actions";
export const metadata = { title: "Integration finding" };

export default async function FindingPage({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const f = finding(u, Number((await params).fid));
  if (!f) notFound();
  const obs = observations(f.id);
  const ctlLinks = linksForFinding(f.id), libCtls = u.is_admin ? libControls().filter((c) => c.status === "Active" && !ctlLinks.some((l) => l.control_id === c.id)) : [];
  const back = `/integrations/findings/${f.id}`;
  const people = f.system_id ? ownerChoices(f.system_id, f.owner_id).map((p) => ({ id: p.id, display_name: p.name })) : [];
  const openObs = obs.filter((o) => o.state === "open").length;
  const why = JSON.parse(f.risk_why) as string[];
  const F = ({ op, children }: { op: string; children: React.ReactNode }) => <form action={integFindingAction}><Back to={back} /><Hidden name="finding_id" value={f.id} /><Hidden name="op" value={op} />{children}</form>;
  return (
    <>
      <IntegNav on="/findings" sub={`${f.type[0].toUpperCase()}${f.type.slice(1)} finding`} />
      <Flash sp={sp} />
      <p className="small"><Link href="/integrations/findings">← Findings</Link></p>
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>{f.title} <Chip v={f.status} tone={f.status === "Open" ? "warn" : f.status === "Closed - verified" || f.status === "Not a finding" ? "ok" : "info"} /></h2>
            <table className="small"><tbody>
              <tr><th scope="row" style={{ width: 190 }}>Type</th><td>{f.type} <span className="mut">(vulnerabilities, configuration failures, alerts and incidents are kept separate)</span></td></tr>
              <tr><th scope="row">Asset</th><td>{f.asset_id ? <Link href={`/integrations/assets/${f.asset_id}`}>{f.asset}</Link> : "—"} · {f.system ? <Link href={`/systems/${f.system_id}`}>{f.system}</Link> : "No system"}</td></tr>
              <tr><th scope="row">Normalized severity</th><td>{f.severity ? <Chip v={f.severity} tone={SEV_TONE[f.severity]} /> : "unknown"} <span className="mut">(highest across sources; each source&apos;s own rating is below)</span></td></tr>
              {(() => { const ti = tiForCves(JSON.parse(f.cves) as string[]); return ti.length > 0 && <tr><th scope="row">Threat intelligence</th><td className="small">{ti.map((t) => <div key={t.id}>{t.type}: {t.name || "(no name)"}{t.marking ? ` [${t.marking}]` : ""} <span className="mut">from {t.source_file}, modified {t.modified?.slice(0, 10) ?? "?"}</span></div>)}<div className="mut">Context only: it does not change this finding's status, severity or risk.</div></td></tr>; })()}
              <tr><th scope="row">Identifiers</th><td className="mono">{[...(JSON.parse(f.cves) as string[]), ...(JSON.parse(f.cwes) as string[]), f.stig_rule].filter(Boolean).join(" ") || "—"}{f.kev ? <> <Chip v="CISA KEV" tone="bad" /></> : null}</td></tr>
              {f.kev ? (() => { const km = kevMap(), hits = (JSON.parse(f.cves) as string[]).map((c) => km.get(c)).filter((x): x is NonNullable<typeof x> => !!x); const p = get<{ kev_catalog: string | null; kev_at: string | null }>("SELECT kev_catalog, kev_at FROM integ_findings WHERE id = ?", f.id); return (
                <tr><th scope="row">Known exploited</th><td className="small">{hits.map((h) => <div key={h.cve}><b className="mono">{h.cve}</b> {h.vendor} {h.product}: added {h.added}, federal due date {h.due}{h.ransomware ? ", known ransomware use" : ""}</div>)}
                  <div className="mut">Enriched from {p?.kev_catalog ?? "the KEV catalog"}{p?.kev_at ? `, matched ${p.kev_at.slice(0, 16)} UTC` : ""}. The due date is CISA's for federal agencies; this finding's due date is set from it when it is earlier.</div></td></tr>); })() : null}
              {(ctlLinks.length > 0 || libCtls.length > 0) && <tr><th scope="row">Library controls</th><td className="small">{ctlLinks.length ? ctlLinks.map((l) => <div key={l.id}><Link href={`/control-library/${l.control_id}`}><b className="mono">{l.ref}</b> {l.title}</Link>{l.note ? <span className="mut"> · {l.note}</span> : null}</div>) : <span className="mut">Not linked to any library control.</span>}
                {libCtls.length > 0 && <form action={libControlAction} className="row" style={{ gap: 6, marginTop: 4 }}><Back to={back} /><Hidden name="op" value="link-finding" /><Hidden name="finding_id" value={f.id} />
                  <label className="f">Link to a control<KeyedSelect name="control_id" defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...libCtls.map((c) => <option key={c.id} value={c.id}>{c.ref} {c.title.slice(0, 60)}</option>)]}</KeyedSelect></label>
                  <label className="f">Why<input name="note" maxLength={1000} /></label><button className="sm auto">Link</button></form>}</td></tr>}
              <tr><th scope="row">First / last seen</th><td>{f.first_seen.slice(0, 16)} / {(f.last_seen ?? "—").slice(0, 16)}</td></tr>
              <tr><th scope="row">Due</th><td>{f.due_date ?? "—"} {f.owner && <>· owner <b>{f.owner}</b></>}</td></tr>
              <tr><th scope="row">How it was grouped</th><td>{f.corr_why}</td></tr>
              {f.marking && <tr><th scope="row">Marking</th><td>{f.marking}</td></tr>}
              {f.status_note && <tr><th scope="row">Note</th><td>{f.status_note}{f.verifier && <> ({f.verifier}, {f.verified_at?.slice(0, 10)})</>}</td></tr>}
              {f.exception_note && <tr><th scope="row">Exception</th><td>{f.exception_note} ({f.exception_until && f.exception_until < new Date().toISOString().slice(0, 10) ? <b>expired {f.exception_until}</b> : <>until {f.exception_until}</>}{f.exception_by && `, by ${f.exception_by}`})</td></tr>}
            </tbody></table>
          </div>
          <section className="card tight" aria-labelledby="h-obs">
            <h2 id="h-obs" style={{ padding: "10px 12px 0" }}>Source observations ({obs.length})</h2>
            <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>Each source&apos;s record is kept as reported. &ldquo;Not detected&rdquo; means the source re-checked the asset and did not report it; that waits for verification and never closes the finding by itself.</p>
            {obs.map((o) => (
              <div key={o.id} style={{ borderTop: "1px solid var(--line2)", padding: "8px 12px" }}>
                <div><b>{o.product}</b> <span className="small mut">via {o.connector ?? "—"}{(JSON.parse(o.sources) as string[]).length > 1 && ` · also reported by ${(JSON.parse(o.sources) as string[]).filter((x) => x !== o.product).join(", ")} (same source family, counted once)`}</span> <Chip v={String(o.state)} tone={o.state === "open" ? "warn" : o.state === "not detected" || o.state === "resolved at source" ? "info" : ""} />{o.review ? <> <Chip v="Review" tone="warn" /></> : null}</div>
                <div className="small">{String(o.title)}</div>
                <table className="small" style={{ marginTop: 4 }}><tbody>
                  <tr><th scope="row" style={{ width: 170 }}>Severity</th><td>source: {o.severity_orig ?? "unknown"} → normalized: {o.severity ?? "unknown"}{o.cvss != null && <> · CVSS {o.cvss} ({o.cvss_version})</>}</td></tr>
                  <tr><th scope="row">Source record</th><td className="mono">{String(o.source_id)}{o.source_ref && <> · {/^https?:\/\//.test(String(o.source_ref)) ? <a href={String(o.source_ref)} rel="noreferrer noopener" target="_blank">open in source</a> : String(o.source_ref)}</>}</td></tr>
                  <tr><th scope="row">Times</th><td>detected {String(o.detected_at ?? "—").slice(0, 16)} · observed {String(o.observed_at ?? "—").slice(0, 16)} · ingested {String(o.ingested_at).slice(0, 16)} · first {String(o.first_seen ?? "—").slice(0, 10)} · last {String(o.last_seen ?? "—").slice(0, 10)}</td></tr>
                  <tr><th scope="row">Source status</th><td>{o.status_orig ?? "—"} · provenance {o.provenance} · confidence {o.confidence}{o.marking ? ` · ${o.marking}` : ""}</td></tr>
                  {(JSON.parse(String(o.controls ?? "[]")) as string[]).length > 0 && <tr><th scope="row">SP 800-53 controls</th><td className="mono">{(JSON.parse(String(o.controls)) as string[]).map((c) => c.toUpperCase().replace(/\.(\d+)$/, "($1)")).join(" ")} <span className="mut" style={{ fontFamily: "inherit" }}>(as the source named them; not a control assessment)</span></td></tr>}
                  {o.remediation && <tr><th scope="row">Remediation</th><td style={{ whiteSpace: "pre-wrap" }}>{String(o.remediation)}</td></tr>}
                </tbody></table>
                {o.raw !== "{}" && <details><summary className="small">Original record</summary><pre className="small" style={{ whiteSpace: "pre-wrap", maxHeight: 240, overflow: "auto" }} tabIndex={0}>{JSON.stringify(JSON.parse(o.raw), null, 2)}</pre></details>}
              </div>
            ))}
          </section>
        </div>
        <div>
          <div className="card">
            <h2>Risk score: {f.risk ?? "—"}</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Operational priority, separate from the sources&apos; severity and from compliance status.</p>
            <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{why.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
          {isOneOf(INCIDENT_TYPES, f.type) ? (() => {
            const inc = f.incident_id ? get<{ id: number; title: string; stage: string; category: number; system_id: number }>("SELECT id, title, stage, category, system_id FROM incidents WHERE id = ?", f.incident_id) : undefined;
            const block = escalateBlocker(f, f.system_id);
            const may = !!f.system_id && (u.is_admin || hasRole(u, f.system_id, [...INCIDENT_ROLES]));
            return (
              <div className="card">
                <h2>Incident</h2>
                {inc ? <p className="small" style={{ marginTop: 0 }}><Link href={`/systems/${inc.system_id}/incidents/${inc.id}`}>Incident #{inc.id}: {inc.title}</Link> · CAT {inc.category} · <Chip v={inc.stage} tone={inc.stage === "Closed" ? "ok" : "warn"} /></p>
                  : <p className="small mut" style={{ marginTop: 0 }}>Not escalated to an incident.</p>}
                {block ? <p className="small mut">{block}</p>
                  : (!inc || inc.stage === "Closed") && (may ? <EscalateForm systemId={f.system_id!} back={back} findingId={f.id} draft={draftFor(f.system_id!, [f.id])} open={openIncidents(f.system_id!)} />
                    : <p className="small mut">A system role (SO, ISSM, ISSO, CCP, PO or SCA) is needed to record an incident.</p>)}
              </div>
            );
          })() : <div className="card">
            <h2>POA&amp;M</h2>
            {(() => {
              const p = f.poam_id ? get<{ id: number; status: string; scheduled_completion: string | null; system_id: number }>("SELECT id, status, scheduled_completion, system_id FROM poam_items WHERE id = ?", f.poam_id) : undefined;
              const block = poamBlocker(f, f.system_id);
              const live = p && ["Open", "Ongoing", "Risk Accepted"].includes(p.status);
              return <>
                {p ? <p className="small" style={{ marginTop: 0 }}><Link href={`/systems/${p.system_id}/poam/${p.id}`}>POA&amp;M item #{p.id}</Link> · <Chip v={p.status} tone={p.status === "Completed" || p.status === "Closed" ? "ok" : "info"} />{p.scheduled_completion && <> · scheduled {p.scheduled_completion}</>}</p>
                  : <p className="small mut" style={{ marginTop: 0 }}>Not on the POA&amp;M.</p>}
                {p && !live && f.status === "Open" && <p className="small" style={{ color: "var(--bad)" }}>The linked item is {p.status.toLowerCase()} but the finding is open again; raise a new item.</p>}
                {block ? <p className="small mut">{block}</p> : !live && <form action={integPoamAction}><Back to={back} /><Hidden name="op" value="raise" /><Hidden name="finding_id" value={f.id} /><button className="sm">Raise POA&amp;M item</button></form>}
                {live && !block && <form action={integPoamAction}><Back to={back} /><Hidden name="op" value="raise" /><Hidden name="finding_id" value={f.id} /><button className="sm">Refresh the item from this finding</button></form>}
              </>;
            })()}
          </div>}
          <div className="card">
            <h2>Remediation</h2>
            <F op="assign">
              <label className="f">Owner<KeyedSelect name="owner_id" defaultValue={f.owner_id ?? ""}><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</KeyedSelect></label>
              <label className="f">Due<input type="date" name="due_date" defaultValue={f.due_date ?? ""} /></label>
              <button className="sm">Save owner and due date</button>
            </F>
            <hr />
            {f.status === "Not a finding" ? <p className="small mut">Every source reports this check as passed or not applicable, and none has reported it failing. If a later result fails it, it opens.</p> : <>
            {(f.status === "Fixed - pending verification" || (f.status === "Open" && !openObs)) && (
              <F op="verify"><label className="f">Verified how<input name="note" required placeholder="e.g. rescan on 2026-12-01 shows the patch" /></label><button className="pri sm">Verify and close</button></F>
            )}
            {openObs > 0 && <p className="small mut">{openObs} source observation(s) still report this as present; it can be verified closed once they no longer do.</p>}
            {f.status !== "Exception" && f.status !== "Closed - verified" && (
              <F op="exception"><label className="f">Exception justification<input name="note" required placeholder="Compensating controls, approver" /></label><label className="f">Expires<input type="date" name="until" required min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} /></label><button className="sm">Record exception</button></F>
            )}
            {f.status !== "False positive" && f.status !== "Closed - verified" && <F op="false-positive"><label className="f">Why it is a false positive<input name="note" /></label><button className="sm">Mark false positive</button></F>}
            {f.status !== "Open" && <F op="reopen"><label className="f">Reason to reopen<input name="note" /></label><button className="sm">Reopen</button></F>}
            </>}
          </div>
        </div>
      </div>
    </>
  );
}
