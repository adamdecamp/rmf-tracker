import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemStats } from "@/lib/systems";
import { IMPL_STATUSES } from "@/lib/rmf";
import { importSctm } from "@/app/actions";
import { TaskList } from "@/components/TaskList";
import { Back, Bar, Flash, Hidden, Kpi } from "@/components/ui";

export default async function Implement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const st = systemStats(sys.id);
  const back = `/systems/${sys.id}/implement`;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g3">
        <Kpi l="Implemented" v={`${st.implPct}%`} h={`${st.total} selected controls`} />
        <div className="card" style={{ gridColumn: "span 2" }}>
          <h2>Implementation status</h2>
          <Bar parts={IMPL_STATUSES.map((s) => ({ v: st.impl[s] ?? 0, cls: s === "Implemented" || s === "Alternative Implementation" ? "ok" : s === "Not Implemented" ? "bad" : s === "Not Applicable" ? "" : "warn" }))} />
          <table className="small" style={{ marginTop: 10 }}><tbody>{IMPL_STATUSES.map((s) => (
            <tr key={s}><td><Link href={`/systems/${sys.id}/controls?impl=${encodeURIComponent(s)}`}>{s}</Link></td><td className="num">{st.impl[s] ?? 0}</td></tr>
          ))}</tbody></table>
        </div>
      </div>
      {edit && (
        <form action={importSctm} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Import an SCTM (CSV or Excel)</h2>
          <p className="small mut">Updates implementation status, assessment result and implementation statement for controls already selected for this system. Columns are matched by header: <i>Control ID</i>, <i>Implementation Status</i>, <i>Assessment Result</i>, <i>Implementation Statement</i>. Export from Excel as CSV first.</p>
          <div className="row"><input type="file" name="file" accept=".csv,.tsv,.txt,.xlsx" required /><button className="auto">Import</button></div>
        </form>
      )}
      <p><Link className="btn pri" href={`/systems/${sys.id}/controls`}>Document control implementations →</Link></p>
      <TaskList systemId={sys.id} step="implement" back={back} canEdit={edit} />
    </>
  );
}
