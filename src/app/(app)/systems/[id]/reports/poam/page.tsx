import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { bareId } from "@/lib/rev";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "POA&M report" };

type P = { id: number; control_id: string | null; weakness: string; severity: string; status: string; poc: string; resources: string; scheduled_completion: string | null; remediation_plan: string; source: string; risk_acceptance: string; acceptance_expires: string | null };

export default async function PoamReport({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const rows = all<P>("SELECT * FROM poam_items WHERE system_id = ? ORDER BY status IN ('Completed', 'Closed'), id", sys.id);
  const ms = all<{ poam_id: number; description: string; due_date: string | null; status: string }>("SELECT m.* FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ? ORDER BY due_date", sys.id);
  return (
    <div>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">Plan of Action and Milestones</h2>
      <p><b>{sys.name}</b> · generated {new Date().toISOString().slice(0, 10)} · {rows.filter((r) => r.status === "Open" || r.status === "Ongoing").length} open of {rows.length}</p>
      <div className="tx"><table className="small">
        <thead><tr><th scope="col">#</th><th scope="col">Weakness</th><th scope="col">Control</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">POC</th><th scope="col">Resources</th><th scope="col">Scheduled</th><th scope="col">Milestones</th><th scope="col">Source</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td>{r.id}</td>
            <td><b>{r.weakness}</b><div style={{ whiteSpace: "pre-wrap" }}>{r.remediation_plan}</div>{r.risk_acceptance && <div><i>Risk accepted{r.status === "Risk Accepted" && r.acceptance_expires ? ` until ${r.acceptance_expires}` : ""}:</i> {r.risk_acceptance}</div>}</td>
            <td className="mono">{r.control_id ? bareId(r.control_id).toUpperCase() : ""}</td><td>{r.severity}</td><td>{r.status}</td><td>{r.poc}</td><td>{r.resources}</td><td className="nowrap">{r.scheduled_completion}</td>
            <td>{ms.filter((m) => m.poam_id === r.id).map((m, i) => <div key={i}>{m.due_date}: {m.description} ({m.status})</div>)}</td><td>{r.source}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
