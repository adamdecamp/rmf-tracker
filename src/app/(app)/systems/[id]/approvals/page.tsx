import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { WORKFLOWS } from "@/lib/rmf";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Chip, Flash, fmtDate } from "@/components/ui";

export const metadata = { title: "Approvals" };

export default async function Approvals({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/approvals`;
  const hist = all<{ id: number; kind: string; status: string; submitted_at: string; closed_at: string | null; who: string }>("SELECT w.*, u.display_name who FROM workflows w LEFT JOIN users u ON u.id = w.submitted_by WHERE w.system_id = ? ORDER BY w.id DESC", sys.id);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g2">{Object.keys(WORKFLOWS).map((k) => <WorkflowPanel key={k} u={u} systemId={sys.id} kind={k} back={back} />)}</div>
      <div className="card tight">
        <h2>All reviews</h2>
        <table><thead><tr><th>#</th><th>Review</th><th>Submitted by</th><th>Submitted</th><th>Closed</th><th>Status</th></tr></thead>
          <tbody>{hist.map((w) => <tr key={w.id}><td>{w.id}</td><td>{WORKFLOWS[w.kind]?.name}</td><td>{w.who}</td><td>{fmtDate(w.submitted_at)}</td><td>{fmtDate(w.closed_at)}</td><td><Chip v={w.status} /></td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
