import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { changesFor, scnFor } from "@/lib/changes";
import { registration } from "@/lib/registration";
import { parseScn, SCN_TYPE_NOTE } from "@/lib/fedramp-scn-core";
import { PrintButton } from "@/components/PrintButton";
import { fmtDate } from "@/components/ui";

export const metadata = { title: "Significant Change Notification" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * A FedRAMP Significant Change Notification in human-readable form (SCN-CSO-HRM asks for human-readable and JSON), with
 * everything SCN-CSO-INF lists, including the two items FedRAMP's draft JSON schema has no field for (the offering's FedRAMP
 * ID and the approver), and the notices with their deadlines.
 */
export default async function Scn({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const list = changesFor(sys.id).filter((c) => { const t = parseScn(c.scn).type; return t === "Adaptive" || t === "Transformative"; });
  const r = scnFor(sys.id, Number(sp.change) || list[0]?.id || 0);
  if (!r || !r.json) return <div className="card empty">No adaptive or transformative change recorded. Evaluate a change on the <Link href={`/systems/${sys.id}/monitor`}>Monitor</Link> step (the FedRAMP significant change section).</div>;
  const { c, s, json, schedule } = r;
  const reg = registration(sys.id);
  const row = (label: string, v: React.ReactNode) => <tr><th scope="row" style={{ width: 240 }}>{label}</th><td style={pre}>{v}</td></tr>;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/changes/${c.id}/scn`}>Download JSON</a>
        <Link className="btn sm" href={`/systems/${sys.id}/monitor?change=${c.id}#change`}>Open the change</Link>
        {list.length > 1 && <span className="small">Other changes: {list.filter((x) => x.id !== c.id).slice(0, 12).map((x) => <Link key={x.id} href={`?change=${x.id}`} style={{ marginRight: 8 }}>#{x.id}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Significant Change Notification</h2>
      <p><b>{sys.name}{sys.acronym && ` (${sys.acronym})`}</b> · change #{c.id}: {c.title} · SCN-CSO-INF</p>
      <table className="small"><tbody>
        {row("Service offering FedRAMP ID", reg.fr_id || <span className="mut">Not recorded (registration profile)</span>)}
        {row("Certification Package Overview", json.certificationPackageOverviewUri || <span className="mut">Not recorded (registration profile); the JSON schema requires it</span>)}
        {row("Assessor", s.assessor || "Not applicable")}
        {row("Related vulnerability", s.relatedVulnerability || "Not applicable")}
        {row("Significant change type", <>{s.type}. {s.type && SCN_TYPE_NOTE[s.type]}{"\n"}Why: {s.explanation}</>)}
        {row("Description", json.changeDescription)}
        {row("Reason", s.reason || <span className="mut">Not recorded</span>)}
        {row("Customer impact", s.customerImpact || <span className="mut">Not recorded</span>)}
        {row("New risks or vulnerabilities", s.newRisks || "None recorded")}
        {row("Plan and timeline", <>{s.plan || <span className="mut">Not recorded</span>}{(s.plannedStart || s.plannedCompletion) && `\nPlanned ${s.plannedStart ?? "?"} to ${s.plannedCompletion ?? "?"}`}{json.impactedControls && `\nControls to verify, assess or validate: ${json.impactedControls.join(", ")}`}</>)}
        {row("Security impact analysis", <>{c.analysis || <span className="mut">Not recorded</span>}{c.analyzed_at && `\n(${c.security_impact} impact; by ${c.analyst} on ${fmtDate(c.analyzed_at)})`}</>)}
        {row("Approver", s.approver || c.decider || <span className="mut">Not recorded</span>)}
      </tbody></table>
      <h2>Notices</h2>
      <table className="small"><thead><tr><th scope="col">Notice</th><th scope="col">Rule</th><th scope="col">Due</th><th scope="col">Sent</th></tr></thead>
        <tbody>{schedule.map((n) => <tr key={n.key}><th scope="row" style={{ fontWeight: 400 }}>{n.label}</th><td className="mono">{n.rule}</td><td>{n.due ?? "—"}</td><td>{n.sent ?? n.state}</td></tr>)}</tbody></table>
      <p className="small mut">Business days are Monday to Friday without the federal holidays of 5 U.S.C. 6103. The JSON follows FedRAMP&apos;s draft schema (FedRAMP/schemas, 2026-06-24), which has no field for the offering&apos;s FedRAMP ID or the approver; both are on this page.</p>
    </div>
  );
}
