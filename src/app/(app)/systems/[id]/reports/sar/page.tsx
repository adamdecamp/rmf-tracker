import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { bareId } from "@/lib/rev";
import { PrintButton } from "@/components/PrintButton";

import { owningRolesOf, independenceText } from "@/lib/appointments";
export const metadata = { title: "Security assessment report" };

type A = { id: number; name: string; kind: string; status: string; start_date: string | null; end_date: string | null; scope: string; methodology: string; summary: string; control_ids: string; independent: number; assessor: string | null; assessor_id: number | null };
type R = { control_id: string; objective_id: string; result: string; methods: string; evidence: string; finding: string; severity: string | null; label: string; title: string };

export default async function Sar({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const list = all<{ id: number; name: string }>("SELECT id, name FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const aid = Number(sp.a ?? sp.assessment) || list[0]?.id; // ?assessment= is what the package bundle asks for
  const a = aid ? get<A>("SELECT a.*, u.display_name assessor FROM assessments a LEFT JOIN users u ON u.id = a.assessor_id WHERE a.id = ? AND a.system_id = ?", aid, sys.id) : undefined;
  if (!a) return <div className="card empty">No assessments yet.</div>;
  const res = all<R>("SELECT r.*, c.label, c.title FROM assessment_results r JOIN controls c ON c.id = r.control_id WHERE r.assessment_id = ? ORDER BY c.family_id, c.sort_id, r.objective_id", a.id);
  const count = (x: string) => new Set(res.filter((r) => r.result === x).map((r) => r.control_id)).size;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        {list.length > 1 && <span className="small">Other assessments: {list.filter((x) => x.id !== a.id).map((x) => <Link key={x.id} href={`?a=${x.id}`} style={{ marginRight: 8 }}>{x.name}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Security Assessment Report</h2>
      <p><b>{sys.name}</b> · {a.name} · {a.kind} · {a.start_date ?? "—"} to {a.end_date ?? "—"} · assessor {a.assessor ?? "—"}{independenceText(a.independent, owningRolesOf(sys.id, a.assessor_id))} · status {a.status}</p>
      <h2>Summary</h2>
      <p>{JSON.parse(a.control_ids).length} controls in scope: {count("Satisfied")} satisfied, {count("Other Than Satisfied")} with findings, {count("Not Applicable")} not applicable.</p>
      <p style={{ whiteSpace: "pre-wrap" }}>{a.summary}</p>
      <h3>Scope</h3><p style={{ whiteSpace: "pre-wrap" }}>{a.scope || "—"}</p>
      <h3>Methodology</h3><p style={{ whiteSpace: "pre-wrap" }}>{a.methodology || "—"}</p>
      <h2>Findings</h2>
      <div className="tx"><table className="small">
        <thead><tr><th scope="col">Control</th><th scope="col">Objective</th><th scope="col">Severity</th><th scope="col">Finding</th><th scope="col">Evidence</th></tr></thead>
        <tbody>{res.filter((r) => r.result === "Other Than Satisfied").map((r, i) => (
          <tr key={i}><td className="nowrap">{r.label} {r.title}</td><td className="mono">{r.objective_id || "—"}</td><td>{r.severity}</td><td style={{ whiteSpace: "pre-wrap" }}>{r.finding}</td><td>{r.evidence}</td></tr>
        ))}</tbody>
      </table></div>
      <h2>All results</h2>
      <div className="tx"><table className="small">
        <thead><tr><th scope="col">Control</th><th scope="col">Objective</th><th scope="col">Result</th><th scope="col">Methods</th></tr></thead>
        <tbody>{res.map((r, i) => <tr key={i}><td className="nowrap"><span className="mono">{bareId(r.control_id).toUpperCase()}</span> {r.title}</td><td className="mono">{r.objective_id || "—"}</td><td>{r.result}</td><td>{r.methods}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}
