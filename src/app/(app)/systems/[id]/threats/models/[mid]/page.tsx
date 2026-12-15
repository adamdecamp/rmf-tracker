import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { modelById, entriesFor, elementOptions, canEditThreats, type ThreatEntry } from "@/lib/threat-models";
import { attackData } from "@/lib/attack";
import {
  methodById, categoryLabel, categoryGroups, buildTrees, dreadSuggestion, parseDread, toRiskProblem, DREAD, ENTRY_STATUSES, TITLE_MAX, TEXT_MAX,
  type Method, type TreeNode,
} from "@/lib/threat-model-core";
import { LEVELS } from "@/lib/risk-core";
import { threatModelAction, threatEntryAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, KeyedSelect, fmtDate } from "@/components/ui";

export const metadata = { title: "Threat model" };

const STATUS_TONE: Record<string, string> = { Open: "warn", Mitigated: "ok", Accepted: "", "Not applicable": "" };

function EntryForm({ m, sysId, modelId, back, e, entries, elements }: { m: Method; sysId: number; modelId: number; back: string; e?: ThreatEntry | undefined; entries: ThreatEntry[]; elements: string; }) {
  const dread = e?.dread ? parseDread(JSON.parse(e.dread)) : null;
  const key = e ? `e${e.id}` : "new";
  return (
    <form action={threatEntryAction}>
      <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="model_id" value={modelId} /><Hidden name="op" value="save" />{e && <Hidden name="id" value={e.id} />}
      <div className="row">
        <label className="f">{m.element}<input name="element" defaultValue={e?.element ?? ""} maxLength={TITLE_MAX} list={elements} /></label>
        <label className="f">Category<KeyedSelect name="category" defaultValue={e?.category ?? m.categories[0].key} required>{categoryGroups(m).map(({ group, categories }) => group
          ? <optgroup key={group} label={group}>{categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</optgroup>
          : categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>))}</KeyedSelect></label>
        <label className="f">ATT&amp;CK technique<input name="attack_id" defaultValue={e?.attack_id ?? ""} placeholder="T1078" maxLength={9} /></label>
      </div>
      {m.tree && (
        <div className="row">
          <label className="f">Under<KeyedSelect name="parent_id" defaultValue={e?.parent_id ?? ""}><option value="">(top: the attacker&apos;s goal)</option>{entries.filter((x) => x.id !== e?.id).map((x) => <option key={x.id} value={x.id}>#{x.id} {x.threat.slice(0, 80)}</option>)}</KeyedSelect></label>
          <label className="f">Gate for its children<KeyedSelect name="gate" defaultValue={e?.gate ?? "OR"}><option value="OR">OR: any child reaches it</option><option value="AND">AND: needs every child</option></KeyedSelect></label>
        </div>
      )}
      <label className="f">Threat<textarea name="threat" defaultValue={e?.threat ?? ""} required maxLength={TEXT_MAX} placeholder={m.categories[0].question} /></label>
      <div className="row">
        <label className="f">Likelihood<KeyedSelect name="likelihood" defaultValue={e?.likelihood ?? ""}><option value="">Not rated</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</KeyedSelect></label>
        <label className="f">Impact<KeyedSelect name="impact" defaultValue={e?.impact ?? ""}><option value="">Not rated</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</KeyedSelect></label>
        <label className="f">Status<KeyedSelect name="status" defaultValue={e?.status ?? "Open"}>{ENTRY_STATUSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
      </div>
      <details>
        <summary className="small">DREAD score (optional)</summary>
        <div className="row">{DREAD.map((d) => (
          <label key={d.key} className="f" title={d.question}>{d.label}<input name={`dread_${d.key}`} type="number" min={0} max={10} step={1} defaultValue={dread ? dread[d.key] : ""} aria-label={`${d.label} (0 to 10): ${d.question}`} /></label>
        ))}</div>
        <p className="small mut">0 to 10 each. A likelihood or impact left as Not rated is filled from the score: likelihood from reproducibility, exploitability and discoverability, impact from damage and affected users.</p>
      </details>
      <label className="f">Mitigation<textarea name="mitigation" defaultValue={e?.mitigation ?? ""} maxLength={TEXT_MAX} placeholder="What counters it, in place or planned." /></label>
      <label className="f">Controls<input name="controls" defaultValue={e?.controls ?? ""} maxLength={500} placeholder="AC-2, IA-2(1), SC-7" /></label>
      <button className={e ? "sm" : "pri"} id={`save-${key}`}>{e ? "Save entry" : "Add entry"}</button>
    </form>
  );
}

export default async function ThreatModelPage({ params, searchParams }: { params: Promise<{ id: string; mid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys } = await loadSystem(params);
  const { mid } = await params;
  const sp = await searchParams;
  const model = await modelById(Number(mid));
  if (!model || model.system_id !== sys.id) notFound();
  const m = methodById(model.method);
  if (!m) notFound();
  const entries = await entriesFor(model.id);
  const edit = canEditThreats(u, sys.id);
  const back = `/systems/${sys.id}/threats/models/${model.id}`;
  const notes = (() => { try { return JSON.parse(model.stage_notes) as Record<string, string>; } catch { return {}; } })();
  const names = new Map(attackData().techniques.map((t) => [t.id, t.name]));
  const elements = await elementOptions(sys.id);
  const listId = "threat-elements";
  const trees = m.tree ? buildTrees(entries) : [];
  const editing = sp.edit ? entries.find((e) => e.id === Number(sp.edit)) : undefined;
  const byCat = m.categories.map((c) => ({ c, n: entries.filter((e) => e.category === c.key).length }));

  const Row = ({ e, depth = 0, derived }: { e: ThreatEntry; depth?: number; derived?: string | null }) => {
    const d = e.dread ? parseDread(JSON.parse(e.dread)) : null;
    return (
      <tr id={`entry-${e.id}`}>
        <td style={{ paddingLeft: 12 + depth * 22 }}>
          {m.tree && <span className="small mut mono">#{e.id} {depth > 0 ? "" : "goal "}</span>}
          <b>{categoryLabel(m, e.category)}</b>{e.element && <span className="mut"> · {e.element}</span>}
          {m.tree && entries.some((x) => x.parent_id === e.id) && <> <Chip v={e.gate} tone="info" /></>}
          <div className="small" style={{ whiteSpace: "pre-wrap" }}>{e.threat}</div>
          {e.attack_id && <div className="small"><Link href={`/threats/attack/${e.attack_id}`}><span className="mono">{e.attack_id}</span> {names.get(e.attack_id) ?? ""}</Link></div>}
          {e.mitigation && <div className="small mut">Mitigation: {e.mitigation}</div>}
          {e.controls && <div className="small mono">{e.controls}</div>}
        </td>
        <td className="small">{e.likelihood || "—"}{m.tree && derived && derived !== e.likelihood && <div className="mut">from children: {derived}</div>}</td>
        <td className="small">{e.impact || "—"}</td>
        <td className="small">{d ? <>{dreadSuggestion(d).score}<div className="mut mono">{DREAD.map((x) => d[x.key]).join("/")}</div></> : "—"}</td>
        <td><Chip v={e.status} tone={STATUS_TONE[e.status]} /></td>
        <td className="small">
          {e.risk_id && e.risk_title ? <Link href={`/systems/${sys.id}/risks#risk-${e.risk_id}`}>In the register</Link> : <>
            {e.risk_id && <div className="mut">Risk deleted</div>}
            {edit && (toRiskProblem(e)
              ? <span className="mut" title={toRiskProblem(e)!}>{e.status === "Not applicable" ? "Not applicable" : "Rate it to add to the register"}</span>
              : <form action={threatEntryAction}><Back to={`${back}#entry-${e.id}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="risk" /><Hidden name="id" value={e.id} /><button className="sm">To risk register</button></form>)}
          </>}
          {edit && <div style={{ marginTop: 4 }}><Link className="small" href={`${back}?edit=${e.id}#edit`}>Edit</Link></div>}
        </td>
      </tr>
    );
  };
  const renderTree = (n: TreeNode<ThreatEntry>, depth: number): React.ReactNode[] => [<Row key={n.entry.id} e={n.entry} depth={depth} derived={n.derived} />, ...n.children.flatMap((c) => renderTree(c, depth + 1))];

  return (
    <>
      <Flash sp={sp} />
      <p><Link href={`/systems/${sys.id}/threats/models`}>← Threat models</Link></p>
      <datalist id={listId}>{elements.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="card">
        <h2>{model.title} <Chip v={m.name} tone="info" /> <Chip v={model.status} tone={model.status === "Reviewed" ? "ok" : ""} /></h2>
        <p className="small">{m.summary}</p>
        {model.scope && <p className="small" style={{ whiteSpace: "pre-wrap" }}><b>Scope:</b> {model.scope}</p>}
        <p className="small mut">Started {fmtDate(model.created_at)}{model.creator && <> by {model.creator}</>}{model.reviewed_at && <> · reviewed {fmtDate(model.reviewed_at)}{model.reviewer && <> by {model.reviewer}</>}</>}. {byCat.length > 8
          ? `${byCat.filter((x) => x.n).length} of ${byCat.length} ${m.kind === "attack model" ? "phases" : "categories"} have entries${byCat.some((x) => x.n) ? `: ${byCat.filter((x) => x.n).map(({ c, n }) => `${c.label} (${n})`).join(", ")}` : ""}.`
          : byCat.map(({ c, n }) => `${c.label}: ${n}`).join(" · ")}</p>
        {edit && (
          <div className="actions">
            <form action={threatModelAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="status" /><Hidden name="id" value={model.id} /><Hidden name="status" value={model.status === "Reviewed" ? "Draft" : "Reviewed"} />
              <button className="sm">{model.status === "Reviewed" ? "Back to draft" : "Mark reviewed"}</button></form>
            <details>
              <summary className="small">Edit or delete the model</summary>
              <form action={threatModelAction}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="save" /><Hidden name="id" value={model.id} /><Hidden name="method" value={model.method} />
                <label className="f">Title<input name="title" defaultValue={model.title} required maxLength={TITLE_MAX} /></label>
                <label className="f">Scope<textarea name="scope" defaultValue={model.scope} maxLength={TEXT_MAX} /></label>
                <button className="sm">Save</button>
              </form>
              <form action={threatModelAction} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="delete" /><Hidden name="id" value={model.id} />
                <button className="sm danger" aria-label={`Delete threat model ${model.title}`}>Delete the model and its entries</button>
                <span className="small mut"> Risks already sent to the register stay there.</span>
              </form>
            </details>
          </div>
        )}
      </div>
      {m.stages.length > 0 && (
        <form action={threatModelAction} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="stages" /><Hidden name="id" value={model.id} />
          <h2>{m.name} {m.id === "pasta" ? "stages" : "steps"}</h2>
          {m.stages.map((st) => (
            <label key={st.key} className="f">{st.label}<span className="small mut" style={{ fontWeight: 400 }}> {st.prompt}</span><textarea name={`stage_${st.key}`} defaultValue={notes[st.key] ?? ""} disabled={!edit} maxLength={TEXT_MAX} /></label>
          ))}
          {edit && <button className="sm">Save notes</button>}
        </form>
      )}
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>{m.tree ? "Attack tree" : "Threats"}</h2>
        {entries.length ? (
          <table>
            <thead><tr><th scope="col">{m.tree ? "Node" : "Threat"}</th><th scope="col">Likelihood</th><th scope="col">Impact</th><th scope="col">DREAD</th><th scope="col">Status</th><th scope="col">Risk</th></tr></thead>
            <tbody>{m.tree ? trees.flatMap((t) => renderTree(t, 0)) : entries.map((e) => <Row key={e.id} e={e} />)}</tbody>
          </table>
        ) : <div className="empty">No entries yet.{m.categories.length > 1 && " Ask each question below of each element."}</div>}
      </div>
      {edit && (
        <div className="card" id="edit">
          <h2>{editing ? `Edit entry${m.tree ? ` #${editing.id}` : ""}` : "Add an entry"}</h2>
          {!editing && categoryGroups(m).map(({ group, categories }) => (
            <div key={group || "all"}>{group && <p className="small" style={{ margin: "8px 0 2px" }}><b>{group}</b></p>}
              <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{categories.map((c) => <li key={c.key}><b>{c.label}:</b> {c.question}</li>)}</ul></div>
          ))}
          <EntryForm key={editing?.id ?? "new"} m={m} sysId={sys.id} modelId={model.id} back={editing ? `${back}#entry-${editing.id}` : `${back}#edit`} e={editing} entries={entries} elements={listId} />
          {editing && (
            <div className="actions" style={{ marginTop: 8 }}>
              <Link className="small" href={`${back}#edit`}>Cancel</Link>
              <form action={threatEntryAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="delete" /><Hidden name="id" value={editing.id} />
                <button className="sm danger" aria-label={`Delete entry ${editing.id}`}>Delete entry</button></form>
            </div>
          )}
        </div>
      )}
    </>
  );
}
