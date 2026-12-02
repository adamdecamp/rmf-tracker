import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { ocrFor, ocrPicture } from "@/lib/fedramp-ocr";
import { ocrAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { PrintButton } from "@/components/PrintButton";
import { Back, Flash, Hidden } from "@/components/ui";

export const metadata = { title: "Ongoing Certification Report" };
export const dynamic = "force-dynamic";

/** An ISO time for reading: "2026-11-30 14:02 UTC" (the JSON keeps the full time). */
const when = (t: string) => `${t.slice(0, 16).replace("T", " ")} UTC`;

const List = ({ xs, none }: { xs: string[]; none: string }) => (xs.length ? <ul style={{ paddingLeft: 18, margin: 0 }}>{xs.map((x, i) => <li key={i}>{x}</li>)}</ul> : <span className="mut">{none}</span>);

/** A FedRAMP Ongoing Certification Report (CCM-OCR-AVL), human-readable, with what is entered per report for editors. */
export default async function Ocr({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const pic = ocrPicture(sys.id);
  const edit = can(EDITOR_ROLES);
  const rid = Number(sp.report) || pic.list[0]?.id || 0;
  const r = rid ? ocrFor(sys.id, rid) : null;
  const back = r ? `/systems/${sys.id}/reports/ocr?report=${r.row.id}` : `/systems/${sys.id}/reports/ocr`;
  const start = edit && <form action={ocrAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="create" /><button className="sm">Start the next report</button></form>;
  if (!r) return <div className="card empty"><Flash sp={sp} />No Ongoing Certification Report yet. Every 3 months, FedRAMP providers report changes, planned changes, accepted vulnerabilities, transformative changes, recommendations, agencies and reportable incidents (CCM-OCR-AVL). {start}</div>;
  const { json: x, entries: e, row } = r;
  return (
    <div style={{ maxWidth: 960 }}>
      <Flash sp={sp} />
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/fedramp/ocr/${row.id}`}>Download JSON</a>
        {start}
        {pic.list.length > 1 && <span className="small">Other reports: {pic.list.filter((y) => y.id !== row.id).slice(0, 8).map((y) => <Link key={y.id} href={`?report=${y.id}`} style={{ marginRight: 8 }}>{y.period_from} to {y.period_to}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Ongoing Certification Report</h2>
      <p><b>{sys.name}{sys.acronym && ` (${sys.acronym})`}</b> · {x.reportPeriod.from} to {x.reportPeriod.to} · CCM-OCR-AVL{row.sent_at ? ` · sent ${row.sent_at}` : " · not sent yet"}</p>
      {!x.certificationPackageOverviewUri && <div className="note noprint">The Certification Package Overview URI isn&apos;t recorded in the registration profile; the JSON schema requires it.</div>}
      <h2>Changes to certification data</h2><List xs={x.certificationDataChanges} none="None in this period." />
      <h2>Planned changes through {x.plannedCertificationDataChanges.planningHorizonThrough}</h2><List xs={x.plannedCertificationDataChanges.changes} none="None planned." />
      <h2>Accepted vulnerabilities</h2><p>{x.acceptedVulnerabilities}</p>
      <h2>Transformative changes</h2><List xs={x.transformativeChanges} none="None in this period." />
      <h2>Updated recommendations</h2><List xs={x.updatedRecommendations} none="None." />
      <h2>Agencies using the product</h2><List xs={x.activeAgencies} none="None listed." />
      <h2>FedRAMP Reportable Incidents</h2>
      {x.reportableIncidents.incidents.length ? <ul style={{ paddingLeft: 18 }}>{x.reportableIncidents.incidents.map((i, k) => <li key={k}>{i.summary}: occurred {when(i.occurredAt)}{i.resolvedAt ? `, resolved ${when(i.resolvedAt)}` : ", not yet resolved"}{i.incidentLessonsLearned && <div className="small">Lessons: {i.incidentLessonsLearned.join("; ")}</div>}</li>)}</ul>
        : <p>No FedRAMP Reportable Incidents occurred during this period.</p>}
      {e.feedbackSummary && <><h2>Feedback on the previous report</h2><p style={{ whiteSpace: "pre-wrap" }}>{e.feedbackSummary}</p></>}
      <p className="small mut">Changes, planned changes, transformative changes and incidents are drawn from the change requests and incidents recorded in RAMP; accepted vulnerabilities from POA&amp;M items now marked Risk Accepted. The JSON follows FedRAMP&apos;s draft OCR schema (FedRAMP/schemas, 2026-06-24); it has no field for the feedback summary (CCM-OCR-AFS), which is on this page.</p>
      {edit && <div className="card noprint">
        <h2>Edit this report</h2>
        <form action={ocrAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="report_id" value={row.id} /><Hidden name="op" value="save" />
          <div className="row"><label className="f">From<input type="date" name="from" defaultValue={row.period_from} required /></label><label className="f">To<input type="date" name="to" defaultValue={row.period_to} required /></label></div>
          <label className="f">Other changes to certification data (one per line)<textarea name="data_changes" rows={3} defaultValue={e.dataChanges.join("\n")} /></label>
          <label className="f">Updated recommendations (one per line)<textarea name="recommendations" rows={3} defaultValue={e.recommendations.join("\n")} /></label>
          <label className="f">Agencies directly using the product (one per line)<textarea name="agencies" rows={3} defaultValue={e.agencies.join("\n")} /></label>
          <label className="f">Accepted vulnerabilities summary (blank: the count by severity from the POA&amp;M)<textarea name="accepted_summary" rows={2} defaultValue={e.acceptedSummary} /></label>
          <label className="f">Summary of feedback and questions on the previous report (anonymized, CCM-OCR-AFS)<textarea name="feedback_summary" rows={3} defaultValue={e.feedbackSummary} /></label>
          <button className="sm pri">Save</button>
        </form>
        <form action={ocrAction} className="row" style={{ marginTop: 8, alignItems: "flex-end" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="report_id" value={row.id} /><Hidden name="op" value="sent" />
          <label className="f">Sent on (blank to clear)<input type="date" name="sent_at" defaultValue={row.sent_at ?? ""} /></label><button className="sm auto" style={{ marginBottom: 10 }}>Record</button></form>
      </div>}
    </div>
  );
}
