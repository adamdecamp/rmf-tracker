import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { WORKFLOWS } from "@/lib/rmf";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { systemPrograms } from "@/lib/accred";
import { workflowOn } from "@/lib/modules";
import { Chip, Flash, fmtDate } from "@/components/ui";

export const metadata = { title: "Approvals" };

export default async function Approvals({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/approvals`;
  // Program sign-offs (such as the FedRAMP application) show only where the program applies.
  const applies = new Set(systemPrograms(sys.id).map((x) => x.program.id));
  const hist = all<{ id: number; kind: string; status: string; submitted_at: string; closed_at: string | null; who: string }>("SELECT w.*, u.display_name who FROM workflows w LEFT JOIN users u ON u.id = w.submitted_by WHERE w.system_id = ? ORDER BY w.id DESC", sys.id);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g2">{Object.keys(WORKFLOWS).filter((k) => workflowOn(k) && (!WORKFLOWS[k].program || applies.has(WORKFLOWS[k].program!))).map((k) => <WorkflowPanel key={k} u={u} systemId={sys.id} kind={k} back={back} />)}</div>
      <div className="card tight">
        <h2>All reviews</h2>
        <table><thead><tr><th scope="col">#</th><th scope="col">Review</th><th scope="col">Submitted by</th><th scope="col">Submitted</th><th scope="col">Closed</th><th scope="col">Status</th></tr></thead>
          <tbody>{hist.map((w) => <tr key={w.id}><td>{w.id}</td><td>{WORKFLOWS[w.kind]?.name}</td><td>{w.who}</td><td>{fmtDate(w.submitted_at)}</td><td>{fmtDate(w.closed_at)}</td><td><Chip v={w.status} /></td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
