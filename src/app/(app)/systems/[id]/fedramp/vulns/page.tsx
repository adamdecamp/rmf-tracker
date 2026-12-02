import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { frVulns, frVulnCandidates, verPicture, linkedPoam } from "@/lib/fedramp-ver";
import { frVulnAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "FedRAMP vulnerabilities" };
export const dynamic = "force-dynamic";

const yn = (v: number | null) => (v == null ? "—" : v ? "Yes" : "No");
const day = (t: string | null) => (t ? t.slice(0, 10) : "—");

/** FedRAMP vulnerability evaluation and reporting (VER) for a system: records, findings not yet under one, and the reports. */
export default async function FrVulns({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/fedramp/vulns`;
  const edit = can(EDITOR_ROLES);
  const pic = verPicture(sys.id);
  const vs = frVulns(sys.id);
  const cands = frVulnCandidates(sys.id);
  const now = new Date();
  const to = sp.to || now.toISOString().slice(0, 10), from = sp.from || new Date(now.getTime() - 30 * 86400_000).toISOString().slice(0, 10);
  const api = `/api/systems/${sys.id}/fedramp/ver`;
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/fedramp`}>← FedRAMP 2026</Link></p>
      {!pic.hasClass && <div className="note">Record the system&apos;s FedRAMP certification class in its registration profile: the evaluation and mitigation timeframes are read for the class.</div>}
      <div className="grid g4">
        <Kpi l="Open" v={pic.open} h={`${pic.unevaluated} not evaluated`} />
        <Kpi l="Overdue" v={pic.overdue} h="Against the class's timeframes" />
        <Kpi l="Accepted" v={pic.accepted} h={pic.mustAccept ? `${pic.mustAccept} must be accepted (VER-TFR-MAV)` : "VER-TFR-MAV at 192 days"} />
        <Kpi l="Findings without a record" v={pic.candidates} h="Scan groups and tool findings" />
      </div>
      <div className="card">
        <h2>Reports</h2>
        <form className="row" style={{ alignItems: "flex-end" }}>
          <label className="f">From<input type="date" name="from" defaultValue={from} /></label><label className="f">To<input type="date" name="to" defaultValue={to} /></label><button className="sm auto" style={{ marginBottom: 10 }}>Set period</button>
        </form>
        <p className="small">For {from} to {to}: <a href={`${api}?kind=vdt&from=${from}&to=${to}`}>Vulnerability detail report (VER-RPT-VDT, JSON)</a> · <a href={`${api}?kind=avi&from=${from}&to=${to}`}>Accepted vulnerability info (VER-RPT-AVI, JSON)</a> · <a href={`${api}?kind=history`}>Historical activity snapshot (VER-TFR-MRH, JSON)</a></p>
        <p className="small mut">Reports cover all activity since the previous one (VER-RPT-PER), at least monthly in a human-readable form (VER-TFR-MHR); this page is that form. Descriptions are what you enter, kept short so they don&apos;t disclose detail that would likely lead to exploitation (VER-RPT-NID); scanner output isn&apos;t included.</p>
      </div>
      <div className="card tight">
        <h2>Vulnerability records ({vs.length})</h2>
        {vs.length === 0 ? <div className="empty">None yet. Open records from current findings below, or enter one found another way.</div> : (
          <div className="tw"><table className="small">
            <thead><tr><th scope="col">Record</th><th scope="col">Detected</th><th scope="col">Evaluated</th><th scope="col">Internet-reachable</th><th scope="col">Likely exploitable</th><th scope="col">N-rating</th><th scope="col">Next deadline</th><th scope="col">Status</th><th scope="col">POA&amp;M</th></tr></thead>
            <tbody>{vs.map(({ v, st }) => (
              <tr key={v.id} className={v.disposition ? "dim" : undefined}>
                <th scope="row" style={{ fontWeight: 400 }}><Link href={`${back}/${v.id}`}>VULN-{v.id}</Link> {v.title}{v.kev_due && <> <Chip v="KEV" tone="bad" /></>}</th>
                <td>{day(v.detected_at)}</td><td>{v.evaluated_at ? day(v.evaluated_at) : <span className="mut">due {day(st.evaluationDue)}</span>}</td>
                <td>{yn(v.irv)}</td><td>{yn(v.lev)}</td><td>{v.pain == null ? "—" : `N${v.pain}`}</td>
                <td>{v.disposition || v.accepted ? "—" : day(st.mitigationDue)}</td>
                <td>{v.disposition ? <Chip v={v.disposition} tone="ok" /> : v.accepted ? <Chip v="Accepted" tone="warn" /> : st.overdue ? <><Chip v="Overdue" tone="bad" /><div className="mut">{st.why.join(" ")}</div></> : <Chip v="Open" tone="info" />}</td>
                <td>{(() => { const p = linkedPoam(sys.id, v); return p ? <Link href={`/systems/${sys.id}/poam/${p.id}`}>#{p.id}</Link> : <span className="mut">—</span>; })()}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </div>
      {edit && <div className="card">
        <h2>Findings without a record ({cands.length})</h2>
        <p className="small">Each scan plugin is one record across its hosts, a grouping VER-EVA-GRV suggests; a security tool&apos;s open vulnerability is one record. The detection time is when the finding was first seen.</p>
        {cands.length > 0 && <form action={frVulnAction} style={{ marginBottom: 8 }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="open_all" /><button className="sm">Open records for all {cands.length}</button></form>}
        {cands.length > 0 && <div className="tw" style={{ maxHeight: 360 }}><table className="small"><thead><tr><th scope="col">Finding</th><th scope="col">Source</th><th scope="col">First seen</th><th scope="col" className="num">Hosts</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{cands.slice(0, 300).map((c) => <tr key={`${c.source}-${c.ref}`}><th scope="row" style={{ fontWeight: 400 }}>{c.title}</th><td>{c.sourceName}</td><td>{day(c.detected)}</td><td className="num">{c.hosts}</td>
            <td><form action={frVulnAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="open" /><Hidden name="source" value={c.source} /><Hidden name="ref" value={c.ref} /><button className="sm">Open</button></form></td></tr>)}</tbody></table></div>}
        <h3>Found another way</h3>
        <form action={frVulnAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="manual" />
          <div className="row">
            <label className="f" style={{ flex: 3 }}>Description<input name="title" required placeholder="Short and non-sensitive (VER-RPT-NID)" /></label>
            <label className="f">Detected (UTC)<input type="datetime-local" name="detected_at" required /></label>
            <label className="f">Source<input name="detection_source" placeholder="Penetration test, bug bounty, disclosure…" /></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Open</button>
          </div>
        </form>
      </div>}
    </>
  );
}
