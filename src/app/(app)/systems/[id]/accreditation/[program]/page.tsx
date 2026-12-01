import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { programStatus, stepHistory, artifactTitles, valuesText, standing } from "@/lib/accred";
import { EDITOR_ROLES, WORKFLOWS, roleName } from "@/lib/rmf";
import { accredAction } from "@/app/actions";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Accreditation workflow" };
export const dynamic = "force-dynamic";

/** One program's workflow for a system: its stages, each step's status and citation, and the form to record it. */
export default async function ProgramPage({ params, searchParams }: { params: Promise<{ id: string; program: string }>; searchParams: Promise<Record<string, string>> }) {
  const { program } = await params;
  const { sys, u, can } = await loadSystem(params);
  const sp = await searchParams;
  const st = programStatus(sys.id, program);
  if (!st) notFound();
  const edit = can(EDITOR_ROLES);
  const back = `/systems/${sys.id}/accreditation/${program}`;
  const arts = all<{ id: number; title: string }>("SELECT id, title FROM artifacts WHERE system_id = ? AND superseded_at IS NULL ORDER BY uploaded_at DESC LIMIT 200", sys.id);
  const p = st.program;
  const history = stepHistory(sys.id, p.id, 10), artNames = artifactTitles(sys.id);
  const itemsById = new Map(p.stages.flatMap((s) => s.items).map((i) => [i.id, i]));
  const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/accreditation`}>← Accreditation</Link></p>
      <div className="card">
        <h2>{p.name} <Chip v={standing(st).text} tone={standing(st).tone} />{st.outcome && st.current && <> <Chip v={`Now: ${st.current.stage.title}`} tone="info" /></>}</h2>
        <p className="small">{p.summary}</p>
        {!st.applies && <div className="note small">Nothing on this system indicates this program applies yet ({p.appliesNote}). The workflow is shown so it can be prepared.</div>}
        <ol className="small" style={{ display: "flex", gap: 6, flexWrap: "wrap", listStyle: "none", padding: 0, margin: "8px 0 0" }}>
          {st.stages.map((s, i) => <li key={s.stage.id}><a href={`#${s.stage.id}`} className={`btn sm ${s.done ? "" : st.current?.stage.id === s.stage.id ? "pri" : ""}`}>{i + 1}. {s.stage.title} {s.done ? "✓" : `(${s.open})`}</a></li>)}
        </ol>
        <p className="small mut" style={{ marginBottom: 0 }}>Source: {p.source.url ? <a href={p.source.url} target="_blank" rel="noreferrer">{p.source.title}</a> : p.source.title}, {p.source.version}{p.source.note ? `. ${p.source.note}` : ""} Authority: {p.authority}, which decides; RAMP records. <Link href={`/systems/${sys.id}/reports/accreditation?program=${p.id}`}>Printable report</Link></p>
      </div>
      {st.stages.map((s, i) => (
        <div key={s.stage.id} className="card" id={s.stage.id}>
          <h2>{i + 1}. {s.stage.title} {s.done ? <Chip v="Done" tone="ok" /> : <Chip v={`${s.open} open`} tone={st.current?.stage.id === s.stage.id ? "warn" : ""} />}</h2>
          <p className="small mut">{s.stage.summary}</p>
          {s.items.map(({ item, state, status, check, due }) => (
            <div key={item.id} style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}>
              <p className="small" style={{ margin: 0 }}><Chip v={status === "done" ? "Done" : "Open"} tone={status === "done" ? "ok" : "warn"} /> <b>{item.title}</b> <span className="mono mut">{item.cite.map((c) => c.id).join(", ")}</span>
                {due && <> <Chip v={`${due < today ? "Was due" : "Due"} ${due}`} tone={due < today ? "bad" : due <= soon ? "warn" : ""} /></>}
                {item.link && <> · <Link href={item.link(st.facts)}>Go there</Link></>}</p>
              {check && <p className="small" style={{ margin: "2px 0", color: status === "done" ? undefined : "var(--warn)" }}>{check.detail}</p>}
              {item.help && <p className="small mut" style={{ margin: "2px 0" }}>{item.help}</p>}
              {state.by && <p className="small mut" style={{ margin: "2px 0" }}>Recorded by {state.by}, {state.at?.slice(0, 16)} UTC.</p>}
              {item.kind === "signoff" && item.workflow && <WorkflowPanel u={u} systemId={sys.id} kind={item.workflow} back={back} note={`Route it for approval: ${WORKFLOWS[item.workflow]?.stages.map(roleName).join(", then ")}.`} />}
              {edit && (item.kind === "record" || item.kind === "attest") && (
                <form action={accredAction} className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                  <Back to={`${back}#${s.stage.id}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="program" value={p.id} /><Hidden name="item" value={item.id} />
                  {(item.fields ?? []).map((f) => (
                    <label key={f.key} className="f" style={{ flex: f.kind === "text" ? 2 : 1, minWidth: 160 }}>{f.label}{f.required === false ? " (optional)" : ""}
                      {f.kind === "choice" ? <KeyedSelect name={`v_${f.key}`} defaultValue={state.values[f.key] ?? ""}><option value="">—</option>{(f.options ?? []).map((o) => <option key={o}>{o}</option>)}</KeyedSelect>
                        : f.kind === "artifact" ? <KeyedSelect name={`v_${f.key}`} defaultValue={state.values[f.key] ?? ""}><option value="">— none</option>{arts.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.title}</option>)}</KeyedSelect>
                        : <input name={`v_${f.key}`} type={f.kind === "date" ? "date" : "text"} defaultValue={state.values[f.key] ?? ""} placeholder={f.placeholder} />}
                    </label>))}
                  {item.kind === "attest" && <label className="chk small" style={{ flex: 3 }}><input type="checkbox" name="attested" defaultChecked={state.attested} /> I confirm this is true for this system</label>}
                  <button className="sm auto" style={{ marginBottom: 10 }}>Save</button>
                </form>
              )}
            </div>
          ))}
        </div>
      ))}
      <section className="card tight" aria-labelledby="h-hist">
        <h2 id="h-hist" style={{ padding: "10px 12px 0" }}>Recent changes</h2>
        {history.length ? <table>
          <thead><tr><th scope="col">When (UTC)</th><th scope="col">Who</th><th scope="col">Step</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{history.map((h, i) => (
            <tr key={i}><td className="small nowrap">{h.at.slice(0, 16)}</td><td className="small">{h.by}</td><td className="small">{h.title}</td>
              <td className="small">{itemsById.get(h.item) ? valuesText(itemsById.get(h.item)!, h.values, (id) => (artNames.has(id) ? `#${id} ${artNames.get(id)}` : `artifact #${id}`)) : ""}{h.attested !== undefined && <div>{h.attested ? "Confirmed" : "Confirmation removed"}</div>}</td></tr>))}</tbody>
        </table> : <p className="small" style={{ padding: "0 12px" }}>Nothing recorded yet. The printable report lists every change.</p>}
      </section>
    </>
  );
}
