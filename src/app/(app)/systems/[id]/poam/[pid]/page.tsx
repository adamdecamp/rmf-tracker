import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { saveMilestone, uploadArtifact } from "@/app/actions";
import { PoamForm, type PoamRow } from "@/components/PoamForm";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";

export default async function PoamItem({ params, searchParams }: { params: Promise<{ id: string; pid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { pid } = await params;
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const p = get<PoamRow>("SELECT p.*, 0 milestones, 0 ms_done FROM poam_items p WHERE p.id = ? AND p.system_id = ?", Number(pid), sys.id);
  if (!p) notFound();
  const back = `/systems/${sys.id}/poam/${p.id}`;
  const ms = all<{ id: number; description: string; due_date: string | null; status: string; completed_at: string | null }>("SELECT * FROM poam_milestones WHERE poam_id = ? ORDER BY due_date", p.id);
  const arts = all<{ id: number; title: string; uploaded_at: string }>("SELECT * FROM artifacts WHERE poam_id = ? ORDER BY id DESC", p.id);
  const edit = can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]);
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/poam`}>← POA&amp;M</Link></p>
      <h2>#{p.id} {p.weakness} <Chip v={p.status} /> <Chip v={p.severity} /></h2>
      <p className="small mut">Opened {fmtDate(p.created_at)}{p.completed_at && ` · completed ${fmtDate(p.completed_at)}`}</p>
      <div className="grid g-21">
        <div className="card">{edit || can(["AO", "AODR"]) ? <PoamForm sysId={sys.id} p={p} back={back} canAccept={can(["AO", "AODR"])} /> : <><p style={{ whiteSpace: "pre-wrap" }}>{p.description}</p><p style={{ whiteSpace: "pre-wrap" }}>{p.remediation_plan}</p></>}</div>
        <div>
          <div className="card">
            <h2>Milestones</h2>
            <table><tbody>{ms.map((m) => (
              <tr key={m.id}><td>{m.description}<div className="small mut">Due {fmtDate(m.due_date)}</div></td><td><Chip v={m.status === "Complete" ? "Complete" : m.due_date && m.due_date < new Date().toISOString().slice(0, 10) ? "Overdue" : "Pending"} /></td>
                <td>{edit && m.status !== "Complete" && <form action={saveMilestone} className="actions"><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="milestone_id" value={m.id} /><button className="sm" name="op" value="complete">Done</button><button className="sm danger" name="op" value="delete">×</button></form>}</td></tr>
            ))}</tbody></table>
            {edit && (
              <form action={saveMilestone} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="op" value="add" />
                <label className="f">Milestone<input name="description" required /></label>
                <div className="row"><label className="f">Due<input type="date" name="due_date" /></label><button className="auto" style={{ marginBottom: 10 }}>Add</button></div>
              </form>
            )}
          </div>
          <div className="card">
            <h2>Closure evidence</h2>
            {arts.map((a) => <div key={a.id} className="small"><a href={`/api/artifacts/${a.id}`}>{a.title}</a> <span className="mut">{fmtDate(a.uploaded_at)}</span></div>)}
            {edit && <form action={uploadArtifact} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="category" value="POA&M Evidence" /><input type="file" name="file" multiple required style={{ marginBottom: 6 }} /><button className="sm">Upload</button></form>}
          </div>
        </div>
      </div>
    </>
  );
}
