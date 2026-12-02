import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { allPrograms, programStatus, stepHistory, artifactTitles, valuesText } from "@/lib/accred";
import { PrintButton } from "@/components/PrintButton";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "Accreditation workflow report" };
export const dynamic = "force-dynamic";

/**
 * One accreditation program's workflow for a system, printable: each stage's steps with their citations, status, what the
 * check found, the recorded values or attestation, who recorded them and when, due dates, and the record of every change.
 * It records where the system stands; the program's authority decides.
 */
export default async function AccreditationReport({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const all = allPrograms(sys.id);
  const pick = all.find((x) => x.program.id === sp.program) ?? all.find((x) => x.applies) ?? all[0];
  const st = programStatus(sys.id, pick.program.id)!;
  const p = st.program, arts = artifactTitles(sys.id);
  const art = (id: string) => (arts.has(id) ? `#${id} ${arts.get(id)}` : `artifact #${id} (removed)`);
  const items = new Map(p.stages.flatMap((s) => s.items).map((i) => [i.id, i]));
  const history = stepHistory(sys.id, p.id);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div style={{ maxWidth: 960 }}>
      <form className="row noprint" style={{ alignItems: "flex-end", marginBottom: 12 }}>
        <label className="f">Program
          <KeyedSelect name="program" defaultValue={p.id}>{all.map((x) => <option key={x.program.id} value={x.program.id}>{x.program.name}{x.applies ? "" : " (not indicated)"}</option>)}</KeyedSelect></label>
        <button className="sm" style={{ marginBottom: 10 }}>Show</button>
        <span className="actions" style={{ marginBottom: 10 }}><PrintButton /></span>
      </form>
      <h2 className="doc-title">{p.name}</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · as of {today}</p>
      <p className="small">Authority: {p.authority}. Source: {p.source.title}, {p.source.version}.{p.source.note ? ` ${p.source.note}` : ""}</p>
      <p className="small">{st.outcome && `Decision recorded: ${st.outcome}${st.granted ? "" : " (not granted)"}. `}{st.complete ? "Every step is done." : `${st.doneItems} of ${st.totalItems} steps done; now at ${st.current!.stage.title} (${st.current!.open} open).`}{!st.applies && ` Nothing on this system indicates this program applies yet (${p.appliesNote}).`} This report records where the system stands; the program&apos;s authority decides. <Link className="noprint" href={`/systems/${sys.id}/accreditation/${p.id}`}>Open the workflow</Link></p>

      {st.stages.map((s, i) => (
        <section key={s.stage.id}>
          <h2>{i + 1}. {s.stage.title} {s.done ? "(done)" : `(${s.open} open)`}</h2>
          <p className="small">{s.stage.summary}</p>
          <div className="tx"><table className="small">
            <thead><tr><th scope="col">Step</th><th scope="col">Status</th><th scope="col">Recorded</th><th scope="col">Due</th></tr></thead>
            <tbody>{s.items.map((r) => {
              const vals = valuesText(r.item, r.state.values, art);
              return (
                <tr key={r.item.id}>
                  <td>{r.item.title}<div className="mono mut">{r.item.cite.map((c) => c.id).join(", ")}</div></td>
                  <td>{r.status === "done" ? "Done" : "Open"}{r.check?.detail && <div className="mut">{r.check.detail}</div>}</td>
                  <td>{r.item.kind === "auto" ? <span className="mut">From RAMP&apos;s records</span> : r.item.kind === "signoff" ? <span className="mut">Sign-off on Approvals</span>
                    : <>{vals}{r.item.kind === "attest" && <div>{r.state.attested ? "Confirmed" : "Not confirmed"}</div>}{r.state.by && <div className="mut">{r.state.by}, {r.state.at?.slice(0, 16)} UTC</div>}{!vals && r.item.kind === "record" && !r.state.by && <span className="mut">Nothing recorded</span>}</>}</td>
                  <td className="nowrap">{r.due ?? ""}</td>
                </tr>);
            })}</tbody>
          </table></div>
        </section>
      ))}

      <h2>Record of changes</h2>
      {history.length ? <div className="tx"><table className="small">
        <thead><tr><th scope="col">When (UTC)</th><th scope="col">Who</th><th scope="col">Step</th><th scope="col">Recorded</th></tr></thead>
        <tbody>{history.map((h, i) => (
          <tr key={i}><td className="nowrap">{h.at.slice(0, 16)}</td><td>{h.by}</td><td>{h.title}</td>
            <td>{items.get(h.item) ? valuesText(items.get(h.item)!, h.values, art) : ""}{h.attested !== undefined && <div>{h.attested ? "Confirmed" : "Confirmation removed"}</div>}</td></tr>))}</tbody>
      </table></div> : <p className="mut small">Nothing has been recorded in this program&apos;s steps yet.</p>}
    </div>
  );
}
