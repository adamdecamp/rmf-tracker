import Link from "next/link";
import { requireUser, hasRole } from "@/lib/auth";
import { all } from "@/lib/db";
import { visibleSystems } from "@/lib/portfolio";
import { integControlResults } from "@/lib/integ-controls";
import { integControlsAssessment } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { IntegNav, SEV_TONE } from "@/components/IntegNav";

export const metadata = { title: "Controls from security tools" };

const TONE: Record<string, string> = { "Other Than Satisfied": "bad", Satisfied: "ok", "Not Applicable": "" };
const label = (c: string) => c.replace(/^r4_/, "").toUpperCase().replace(/\.(\d+)/, "($1)");

export default async function IntegControls({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const systems = visibleSystems(u).filter((s) => !s.disposed_at);
  const sys = systems.find((s) => s.id === Number(sp.system)) ?? systems[0];
  const r = sys ? integControlResults(sys.id) : null;
  const selected = sys ? new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", sys.id).map((x) => x.control_id.replace(/^r4_/, ""))) : new Set<string>();
  const ots = r?.rows.filter((x) => x.result === "Other Than Satisfied").length ?? 0;
  const sat = r?.rows.filter((x) => x.result === "Satisfied").length ?? 0;
  const canRecord = !!sys && (u.is_admin || hasRole(u, sys.id, ["SCA", "ISSM"]));
  return (
    <>
      <IntegNav on="/controls" sub="Configuration checks from every connected tool (SCAP results, STIG checklists), rolled up to SP 800-53 controls through their CCIs" />
      <Flash sp={sp} />
      <form method="get" className="card actions noprint">
        <label className="small">System <KeyedSelect name="system" defaultValue={sys?.id ?? ""}>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
        <button className="sm">Show</button>
      </form>
      {!sys || !r ? <div className="empty">No systems you can see.</div> : <>
        <div className="grid g4">
          <Kpi l="Controls with tool results" v={r.rows.length} h={`${r.rev === "rev4" ? "Rev. 4" : "Rev. 5"} controls, through the DISA CCI list`} />
          <Kpi l="Other Than Satisfied" v={<span style={{ color: ots ? "var(--bad)" : undefined }}>{ots}</span>} h="At least one mapped check is open" />
          <Kpi l="Satisfied" v={sat} h="Every mapped check passed or is not applicable" />
          <Kpi l="Checks" v={r.checks} h={`${r.noCci} without a CCI mapping${r.otherRev ? ` · ${r.otherRev} mapped only in the other revision` : ""}`} />
        </div>
        <section className="card tight" aria-labelledby="h-ctl">
          <div className="actions" style={{ padding: "12px 12px 0" }}>
            <h2 id="h-ctl" style={{ margin: 0, flex: 1 }}>{sys.name}</h2>
            {canRecord && r.rows.length > 0 && <form action={integControlsAssessment}><Back to={`/integrations/controls?system=${sys.id}`} /><Hidden name="system_id" value={sys.id} /><button className="pri sm">Record as a continuous monitoring assessment</button></form>}
          </div>
          <p className="small mut" style={{ padding: "0 12px", margin: "6px 0 0" }}>
            A control is Other Than Satisfied when any mapped check is open (an exception doesn&apos;t make a check pass), and Satisfied when every mapped check passed or is not applicable.
            Checks not yet reviewed leave the result open. Checks a source no longer reports are left out. The STIGs tab rolls up its own checklist imports the same way.
            Recording creates an In Progress assessment of the selected controls for an SCA or ISSM to review.
          </p>
          <table>
            <thead><tr><th scope="col">Control</th><th scope="col">Result</th><th scope="col" className="num">Checks</th><th scope="col">Open checks</th><th scope="col">Sources</th></tr></thead>
            <tbody>{r.rows.map((x) => (
              <tr key={x.control}>
                <td className="nowrap"><Link href={`/systems/${sys.id}/controls`}>{label(x.control)}</Link>{!selected.has(x.control) && <div className="small mut">not selected</div>}</td>
                <td>{x.result ? <Chip v={x.result} tone={TONE[x.result]} /> : <span className="small mut">Not reviewed</span>}</td>
                <td className="num small">{x.total}<div className="mut">{x.pass} passed · {x.na} N/A{x.notReviewed ? ` · ${x.notReviewed} not reviewed` : ""}</div></td>
                <td className="small">{x.open.slice(0, 4).map((o) => <div key={o.id}>{o.severity && <Chip v={o.severity} tone={SEV_TONE[o.severity]} />} <Link href={`/integrations/findings/${o.id}`}>{o.rule ? `${o.rule}: ` : ""}{o.title.slice(0, 70)}</Link> <span className="mut">{o.asset}</span></div>)}{x.open.length > 4 && <div className="mut">and {x.open.length - 4} more</div>}</td>
                <td className="small">{x.sources.join(", ")}</td>
              </tr>
            ))}</tbody>
          </table>
          {!r.rows.length && <div className="empty">No configuration checks with CCIs for this system yet. Import SCAP/XCCDF results or STIG checklists through a connector.</div>}
        </section>
      </>}
    </>
  );
}
