import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { iecReportFor, incidentsFor } from "@/lib/incidents";
import { parseIec, IEC_REPORTS, PAIN_TEXT, type IecReport } from "@/lib/fedramp-iec-core";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "FedRAMP Incident Report" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;
/** An ISO time for reading: "2026-11-30 14:02 UTC" (the JSON keeps the full time). */
const when = (t: string) => `${t.slice(0, 16).replace("T", " ")} UTC`;

/** A FedRAMP Initial, Ongoing or Final Incident Report (IEC-CSO-IIR, -OIR, -FIR) in human-readable form; the JSON has the same content. */
export default async function IecReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const reportable = incidentsFor(sys.id).filter((i) => parseIec(i.fr).reportable === "yes");
  const type = (isOneOf(IEC_REPORTS, sp.type) ? sp.type : "Initial") as IecReport;
  const r = iecReportFor(sys.id, Number(sp.incident) || reportable[0]?.id || 0, type);
  if (!r) return <div className="card empty">No FedRAMP Reportable Incident recorded. Evaluate one on its incident page (FedRAMP incident communication).</div>;
  if (!r.report) return <div className="card empty">{r.error} <Link href={`/systems/${sys.id}/incidents/${r.i.id}#fedramp`}>Open the incident</Link></div>;
  const x = r.report;
  const row = (label: string, v: React.ReactNode) => v ? <tr><th scope="row" style={{ width: 240 }}>{label}</th><td style={pre}>{v}</td></tr> : null;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/incidents/${r.i.id}/fedramp?type=${type}`}>Download JSON</a>
        {IEC_REPORTS.filter((t) => t !== type).map((t) => <Link key={t} className="btn sm" href={`?incident=${r.i.id}&type=${t}`}>{t} report</Link>)}
        <Link className="btn sm" href={`/systems/${sys.id}/incidents/${r.i.id}#fedramp`}>Open the incident</Link>
      </div>
      <h2 className="doc-title">FedRAMP {type} Incident Report</h2>
      <p><b>{sys.name}{sys.acronym && ` (${sys.acronym})`}</b> · {x.providerTrackingId} · {type === "Initial" ? "IEC-CSO-IIR" : type === "Ongoing" ? "IEC-CSO-OIR" : "IEC-CSO-FIR"}</p>
      <table className="small"><tbody>
        {row("Certification Package Overview", x.certificationPackageOverviewUri || <span className="mut">Not recorded (registration profile); the JSON schema requires it</span>)}
        {row("Federal incident response coordinator", x.federalIncidentCoordinator ?? <span className="mut">Not recorded</span>)}
        {row("Description", x.incidentDescription)}
        {row("Timeline", [x.timeline.startedAt && `Started ${when(x.timeline.startedAt)}`, `Detected ${when(x.timeline.detectedAt)}${x.timeline.detectionSource ? ` by ${x.timeline.detectionSource}` : ""}`,
          x.timeline.evaluationCompletedAt && `Reportable incident evaluation completed ${when(x.timeline.evaluationCompletedAt)}`,
          ...(x.timeline.milestones ?? []).map((m) => `${when(m.occurredAt)}: ${m.milestoneDescription}`)].filter(Boolean).join("\n"))}
        {row("Potential Agency Impact", `N${x.potentialImpact.currentRating}: ${PAIN_TEXT[x.potentialImpact.currentRating]}${x.potentialImpact.historicalRating ? `\nEarlier: ${x.potentialImpact.historicalRating.map((n) => `N${n}`).join(", ")}` : ""}${x.potentialImpact.evaluationNotes ? `\n${x.potentialImpact.evaluationNotes}` : ""}`)}
        {row("Functional impact", x.functionalImpact)}
        {row("Recovery plan", x.recoveryPlan)}
        {row("Likely affected agencies", x.affectedAgencies?.join("\n"))}
        {row("Observed activity", x.observedActivity)}
        {row("Indicators of compromise", x.indicatorsOfCompromise?.join("\n"))}
        {row("Related CVEs", x.relatedCveIds?.join(", "))}
        {row("Root cause", x.rootCause)}
        {row("Response and recovery", x.responseAndRecoveryActivities)}
        {row("Resolved", x.resolvedAt && when(x.resolvedAt))}
      </tbody></table>
      <p className="small mut">Times are UTC. The JSON follows FedRAMP&apos;s draft incident report schema (FedRAMP/schemas, 2026-06-24).</p>
    </div>
  );
}
