import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { incident, incidentEvents, statusOf, catName, reportTone, timeLeft, closeProblem, STAGES, INCIDENT_ROLES } from "@/lib/incidents";
import { incidentAction } from "@/app/actions";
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
