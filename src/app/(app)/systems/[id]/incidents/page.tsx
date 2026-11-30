import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { incidentsFor, statusOf, catName, reportTone, timeLeft, INCIDENT_ROLES } from "@/lib/incidents";
import { IncidentForm } from "@/components/IncidentForm";
import { Chip, Flash, Kpi } from "@/components/ui";

export const metadata = { title: "Incidents" };


export default async function Incidents({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const list = incidentsFor(sys.id);
  const now = Date.now();
  const rows = list.map((i) => ({ i, r: statusOf(i, now) }));
  const open = rows.filter((x) => x.i.stage !== "Closed");
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Open" v={open.length} h={`${list.length - open.length} closed`} />
        <Kpi l="Reports overdue (IR-6)" v={open.filter((x) => x.r.state === "Overdue").length} h="Past the reporting deadline with no report recorded" />
        <Kpi l="PII involved" v={open.filter((x) => x.i.pii).length} h="Open incidents that may be breaches" />
        <Kpi l="Reported late" v={rows.filter((x) => x.r.state === "Reported late").length} h="All time" />
      </div>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Incident</th><th scope="col">Category</th><th scope="col">Stage</th><th scope="col">Detected (UTC)</th><th scope="col">External report</th></tr></thead>
          <tbody>{rows.map(({ i, r }) => (
            <tr key={i.id}>
              <td>{i.id}</td>
              <td><Link href={`/systems/${sys.id}/incidents/${i.id}`}><b>{i.title}</b></Link>{!!i.pii && <> <Chip v="PII" tone="bad" /></>}<div className="small mut">{i.impact} impact</div></td>
              <td className="small">{catName(i.category)}</td>
              <td><Chip v={i.stage} tone={i.stage === "Closed" ? "ok" : undefined} /></td>
              <td className="small nowrap">{i.detected_at.slice(0, 16).replace("T", " ")}</td>
              <td className="small"><Chip v={r.state} tone={reportTone(r.state)} />{r.state === "Due" && timeLeft(r.minutesLeft)}{i.report_ref && <div className="mut">{i.report_to} · {i.report_ref}</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No incidents recorded.</div>}
      </div>
      {can([...INCIDENT_ROLES]) && (
        <div className="card">
          <h2>Record an incident or reportable event (IR-5, IR-6)</h2>
          <p className="small mut">Reporting deadlines run from the detection time. Set them under Settings &amp; data to match your CSSP or component requirements.</p>
          <IncidentForm sysId={sys.id} back={`/systems/${sys.id}/incidents`} />
        </div>
      )}
    </>
  );
}
