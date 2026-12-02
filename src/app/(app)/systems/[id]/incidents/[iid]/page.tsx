import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { incident, incidentEvents, statusOf, catName, reportTone, timeLeft, closeProblem, STAGES, INCIDENT_ROLES } from "@/lib/incidents";
import { incidentAction } from "@/app/actions";
import { frRelevant } from "@/lib/fedramp26";
import { parseIec, painInEffect, PAIN_TEXT, IEC_REPORTS } from "@/lib/fedramp-iec-core";
import { IncidentForm } from "@/components/IncidentForm";
import { incidentAlerts } from "@/lib/integ-incident";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ iid: string }> }) { return { title: `Incident #${Number((await params).iid)}` }; }

const utc = (t: string | null) => (t ? `${t.slice(0, 16).replace("T", " ")} UTC` : "—");

export default async function IncidentPage({ params, searchParams }: { params: Promise<{ id: string; iid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { iid } = await params;
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const i = incident(sys.id, Number(iid));
  if (!i) notFound();
  const back = `/systems/${sys.id}/incidents/${i.id}`;
  const r = statusOf(i);
  const events = incidentEvents(i.id);
  const edit = can([...INCIDENT_ROLES]);
  const closed = i.stage === "Closed";
  const blockClose = closeProblem(i, r);
  const fr = frRelevant(sys.id).show;
  const iec = parseIec(i.fr);
  const pain = painInEffect(iec);
  const dt = (v: string | null) => (v ? v.slice(0, 16) : "");
  const Act = ({ children }: { children: React.ReactNode }) => <form action={incidentAction} className="actions"><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="incident_id" value={i.id} />{children}</form>;
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/incidents`}>← Incidents</Link></p>
      <h2>#{i.id} {i.title} <Chip v={i.stage} tone={closed ? "ok" : undefined} /> {!!i.pii && <Chip v="PII involved" tone="bad" />}</h2>
      <p className="small mut">{catName(i.category)} · {i.impact} impact · detected {utc(i.detected_at)} · recorded by {i.creator ?? "—"}{closed && ` · closed ${utc(i.closed_at)} by ${i.closer}`}</p>
      <div className="grid g-21">
        <div className="card"><IncidentForm sysId={sys.id} i={i} back={back} disabled={!edit || closed} /></div>
        <div>
          <div className="card">
            <h2>External report (IR-6)</h2>
            <p className="small"><Chip v={r.state} tone={reportTone(r.state)} />{r.state === "Due" && timeLeft(r.minutesLeft)}{r.due && <> Due by {utc(r.due)}{i.pii ? " (PII: one hour)" : ""}.</>}</p>
            {i.reported_at && <p className="small">Reported {utc(i.reported_at)} to <b>{i.report_to}</b>{i.report_ref && <> · ref <span className="mono">{i.report_ref}</span></>}</p>}
            {edit && !closed && r.required && (
              <Act>
                <Hidden name="op" value="report" />
                <div style={{ width: "100%" }}>
                  <label className="f">Reported at (UTC)<input type="datetime-local" name="reported_at" defaultValue={(i.reported_at ?? new Date().toISOString()).slice(0, 16)} /></label>
                  <label className="f">Reported to<input name="report_to" defaultValue={i.report_to} placeholder="CSSP, CISA, component SOC" /></label>
                  <label className="f">Reference / ticket<input name="report_ref" defaultValue={i.report_ref} /></label>
                  <button className="sm">{i.reported_at ? "Correct the report" : "Record the report"}</button>
                </div>
              </Act>
            )}
          </div>
          <div className="card">
            <h2>Handling (IR-4)</h2>
            <div className="small" style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 8 }}>{STAGES.map((st) => <Chip key={st} v={st} tone={st === i.stage ? "info" : undefined} />)}</div>
            {edit && (
              <Act>
                <Hidden name="op" value="stage" />
                <KeyedSelect name="stage" aria-label="Next stage" defaultValue={STAGES[Math.min(STAGES.indexOf(i.stage as never) + 1, STAGES.length - 1)]}>{STAGES.filter((st) => st !== i.stage).map((st) => <option key={st} value={st}>{st}{st === "Closed" ? " (ISSM)" : ""}</option>)}</KeyedSelect>
                <input name="note" aria-label="Stage change note (optional)" placeholder="Note (optional)" style={{ width: 160 }} />
                <button className="sm">{closed ? "Reopen" : "Set stage"}</button>
              </Act>
            )}
            {!closed && blockClose && <p className="small mut">To close: {blockClose}</p>}
            {edit && !i.poam_id && (i.lessons || i.root_cause) && <Act><Hidden name="op" value="poam" /><button className="sm">Create a POA&amp;M item from the lessons learned</button></Act>}
            {i.poam_id && <p className="small">Tracked by <Link href={`/systems/${sys.id}/poam/${i.poam_id}`}>POA&amp;M item #{i.poam_id}</Link>.</p>}
          </div>
          {(() => {
            const alerts = incidentAlerts(i.id);
            return alerts.length > 0 && (
              <div className="card">
                <h2>Security tool alerts ({alerts.length})</h2>
                {alerts.map((a) => <div key={a.id} className="small" style={{ marginBottom: 4 }}><Link href={`/integrations/findings/${a.id}`}>#{a.id} {a.title}</Link> <span className="mut">· {a.severity ?? "unknown"} · {a.asset ?? "no asset"} · {a.sources ?? "—"} · {a.status}</span></div>)}
              </div>
            );
          })()}
          {fr && <div className="card" id="fedramp">
            <h2>FedRAMP incident communication (IEC)</h2>
            <p className="small">{iec.reportable === "yes" ? <><Chip v="FedRAMP Reportable Incident" tone="bad" /> Potential Agency Impact <b>N{pain.rating}</b>{pain.assumed ? " (not yet rated: N5 by default, IEC-CSO-DPR)" : ` (${PAIN_TEXT[pain.rating]})`}</>
              : iec.reportable === "no" ? <Chip v="Not FedRAMP reportable" tone="ok" /> : <span className="mut">Not evaluated. Promptly decide whether it affects, or likely affects, the confidentiality or integrity of federal customer data (IEC-CSO-EFR).</span>}
              {iec.evaluation && <span className="mut"> {iec.evaluation}</span>}</p>
            {iec.painHistory.length > 0 && <p className="small mut">Earlier ratings: {iec.painHistory.map((h) => `N${h.rating} (${h.at.slice(0, 16).replace("T", " ")})`).join(", ")}</p>}
            {iec.reportable === "yes" && <>
              <p className="small">Reports: {IEC_REPORTS.map((t) => <span key={t} style={{ marginRight: 10 }}><a href={`/api/systems/${sys.id}/incidents/${i.id}/fedramp?type=${t}`}>{t} (JSON)</a> · <Link href={`/systems/${sys.id}/reports/iec?incident=${i.id}&type=${t}`}>print</Link></span>)}</p>
              {iec.sent.length > 0 && <p className="small">Sent: {iec.sent.map((x, k) => <span key={k}>{x.type} {utc(x.at)}{k < iec.sent.length - 1 ? "; " : ""}</span>)}</p>}
              {edit && <form action={incidentAction} className="row" style={{ alignItems: "flex-end" }}><Back to={`${back}#fedramp`} /><Hidden name="system_id" value={sys.id} /><Hidden name="incident_id" value={i.id} /><Hidden name="op" value="fr_sent" />
                <label className="f">Report sent<KeyedSelect name="type" defaultValue={iec.sent.length ? "Ongoing" : "Initial"}>{IEC_REPORTS.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></label>
                <label className="f">At (UTC)<input type="datetime-local" name="at" /></label><button className="sm auto" style={{ marginBottom: 10 }}>Record</button></form>}
            </>}
            {edit && <details open={!iec.reportable}><summary className="small">{iec.reportable ? "Edit the evaluation and report details" : "Evaluate"}</summary>
              <form action={incidentAction}><Back to={`${back}#fedramp`} /><Hidden name="system_id" value={sys.id} /><Hidden name="incident_id" value={i.id} /><Hidden name="op" value="fr" />
                <div className="row">
                  <label className="f">FedRAMP Reportable Incident?<KeyedSelect name="fr_reportable" defaultValue={iec.reportable}><option value="">— not evaluated</option><option value="yes">Yes</option><option value="no">No</option></KeyedSelect></label>
                  <label className="f">Evaluation completed (UTC)<input type="datetime-local" name="fr_evaluated_at" defaultValue={dt(iec.evaluatedAt)} /></label>
                  <label className="f">PAIN rating<KeyedSelect name="fr_pain" defaultValue={iec.pain == null ? "" : String(iec.pain)}><option value="">Not rated (N5 by default)</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>N{n}: {PAIN_TEXT[n]}</option>)}</KeyedSelect></label>
                </div>
                <label className="f">Evaluation<textarea name="fr_evaluation" rows={2} defaultValue={iec.evaluation} placeholder="Why it does or doesn't affect the confidentiality or integrity of federal customer data" /></label>
                <label className="f">Rating explanation (IEC-CSO-EFI)<input name="fr_pain_notes" defaultValue={iec.painNotes} /></label>
                <div className="row">
                  <label className="f" style={{ flex: 2 }}>Federal incident response coordinator<input name="fr_coordinator" defaultValue={iec.coordinator} placeholder="Name and contact information" /></label>
                  <label className="f">Started (UTC)<input type="datetime-local" name="fr_started_at" defaultValue={dt(iec.startedAt)} /></label>
                  <label className="f">Detection source<input name="fr_detection_source" defaultValue={iec.detectionSource} /></label>
                </div>
                <label className="f">Functional impact on agencies<textarea name="fr_functional_impact" rows={2} defaultValue={iec.functionalImpact} placeholder="Impact to confidentiality and/or integrity, and the federal customer data types affected" /></label>
                <label className="f">Recovery plan, milestones and timelines<textarea name="fr_recovery_plan" rows={2} defaultValue={iec.recoveryPlan} /></label>
                <label className="f">Likely affected customer agencies (one per line)<textarea name="fr_agencies" rows={2} defaultValue={iec.agencies.join("\n")} /></label>
                <p className="small mut" style={{ margin: "4px 0" }}>For the Ongoing and Final reports (IEC-CSO-OIR); the root cause is the incident&apos;s own.</p>
                <label className="f">Observed activity<textarea name="fr_observed" rows={2} defaultValue={iec.observedActivity} /></label>
                <div className="row">
                  <label className="f" style={{ flex: 2 }}>Indicators of compromise (one per line)<textarea name="fr_iocs" rows={2} defaultValue={iec.iocs.join("\n")} /></label>
                  <label className="f">Related CVEs<textarea name="fr_cves" rows={2} defaultValue={iec.cves.join("\n")} placeholder="CVE-2026-12345" /></label>
                </div>
                <label className="f">Response and recovery activities<textarea name="fr_response" rows={2} defaultValue={iec.responseActivities} /></label>
                <label className="f">Resolved and recovered (UTC; for the Final report, default the closing time)<input type="datetime-local" name="fr_resolved_at" defaultValue={dt(iec.resolvedAt)} /></label>
                <button className="sm">Save</button>
              </form>
            </details>}
          </div>}
          <div className="card">
            <h2>Timeline</h2>
            {events.map((e) => <div key={e.id} className="small" style={{ marginBottom: 6 }}><span className="mut">{e.at.slice(0, 16)} · {e.username ?? "—"} · {e.kind}</span><div style={{ whiteSpace: "pre-wrap" }}>{e.text}</div></div>)}
            {edit && <Act><Hidden name="op" value="note" /><input name="note" aria-label="Timeline note" placeholder="Add a note to the timeline" style={{ flex: 1 }} /><button className="sm">Add</button></Act>}
          </div>
        </div>
      </div>
    </>
  );
}
