import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { EDITOR_ROLES, SYSTEM_ROLES } from "@/lib/rmf";
import { systemControls } from "@/lib/systems";
import { bareId } from "@/lib/rev";
import { controlAcronym } from "@/lib/emass-core";
import { reviews, reviewEvents, suggestedTemplates, OUTCOMES, type ReviewFull } from "@/lib/reviews";
import { addStandardReviews, saveReview, deleteReview, recordReview } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { controlLinker } from "@/lib/page";
import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Reviews" };

const TONE: Record<string, string> = { Overdue: "bad", "Due soon": "warn", Current: "ok", Paused: "" };
const OUT_TONE: Record<string, string> = { Completed: "ok", "Completed with findings": "warn", "Not completed": "bad" };

function EditForm({ sysId, back, r }: { sysId: number; back: string; r?: ReviewFull }) {
  return (
    <form action={saveReview} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{r && <Hidden name="review_id" value={r.id} />}
      <h2>{r ? `Edit ${r.title}` : "Add an activity"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Activity"><input name="title" defaultValue={r?.title} required maxLength={200} placeholder="Disaster recovery tabletop" /></Field>
        <Field label="Control" hint="Optional, e.g. CP-4"><input name="control_id" defaultValue={r?.control_id ? controlAcronym(r.control_id) : ""} maxLength={20} /></Field>
        <Field label="Every (months)"><input name="months" type="number" min={1} max={60} defaultValue={r?.months ?? 12} required /></Field>
        <Field label="Owner"><KeyedSelect name="owner_role" defaultValue={r?.owner_role ?? "ISSO"}>{SYSTEM_ROLES.filter((x) => x.id !== "VIEW").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
        <Field label="First due" hint="Only used until it is first recorded as done"><input type="date" name="first_due" defaultValue={r?.first_due ?? ""} /></Field>
        <label className="chk" style={{ paddingTop: 20 }}><input type="checkbox" name="active" defaultChecked={r ? !!r.active : true} /> Active (clear to pause)</label>
      </div>
      <Field label="Notes and basis"><textarea name="notes" rows={2} defaultValue={r?.notes} maxLength={2000} /></Field>
      <div className="actions"><button className="pri">{r ? "Save" : "Add"}</button>{r && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Reviews({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const ctl = controlLinker(sys.id);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/reviews`;
  const edit = can(EDITOR_ROLES);
  const rec = can([...EDITOR_ROLES, "SCA"]);
  const list = reviews(sys.id);
  const active = list.filter((r) => r.active);
  const overdue = active.filter((r) => r.state.state === "Overdue"), soon = active.filter((r) => r.state.state === "Due soon");
  const selected = new Set(systemControls(sys.id).filter((r) => r.included).map((r) => bareId(r.control_id)));
  const suggest = suggestedTemplates(selected, new Set(list.map((r) => r.template_key).filter((k): k is string => !!k)));
  const editing = edit && sp.edit ? list.find((r) => r.id === Number(sp.edit)) : undefined;
  const recording = rec && sp.record ? list.find((r) => r.id === Number(sp.record)) : undefined;
  const artifacts = artifactChoices(sys.id);
  const history = reviewEvents(sys.id).slice(0, 30);
  const today = new Date().toISOString().slice(0, 10);
  const next = active.filter((r) => r.state.state !== "Overdue").sort((a, b) => a.state.due.localeCompare(b.state.due))[0];
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Activities tracked" v={active.length} h={list.length > active.length ? `${list.length - active.length} paused` : "Annual tests, reviews and checks"} />
        <Kpi l="Overdue" v={<span style={{ color: overdue.length ? "var(--bad)" : undefined }}>{overdue.length}</span>} h="Past due, or never recorded" />
        <Kpi l="Due within 30 days" v={<span style={{ color: soon.length ? "var(--warn)" : undefined }}>{soon.length}</span>} h="Owners get email reminders" />
        <Kpi l="Next due" v={next ? next.state.due : "—"} h={next ? next.title : "Nothing scheduled"} />
      </div>

      {recording && (
        <form action={recordReview} className="card">
          <Back to={`${back}?record=${recording.id}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="review_id" value={recording.id} />
          <h2>Record: {recording.title}</h2>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Date done"><input type="date" name="done_on" defaultValue={today} max={today} required /></Field>
            <Field label="Outcome"><KeyedSelect name="outcome" defaultValue="Completed">{OUTCOMES.map((o) => <option key={o}>{o}</option>)}</KeyedSelect></Field>
            <Field label="Evidence" hint="Upload the after-action report or sign-in sheet on the Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue=""><option value="">None</option>{artifacts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></Field>
          </div>
          <Field label="Summary" hint="Required for findings or when not completed"><textarea name="summary" rows={3} maxLength={4000} placeholder="Scope, participants, results, lessons learned" /></Field>
          <label className="chk"><input type="checkbox" name="make_poam" /> Open a POA&amp;M item for the findings (when not fully completed)</label>
          <p className="small mut">&quot;Completed&quot; and &quot;Completed with findings&quot; set the next due date from this date. &quot;Not completed&quot; is kept in the history but leaves the activity due.</p>
          <div className="actions"><button className="pri">Record</button><Link className="btn" href={back}>Cancel</Link></div>
        </form>
      )}

      {editing ? <EditForm key={editing.id} sysId={sys.id} back={back} r={editing} /> : (
        <div className="grid g2">
          {edit && <EditForm sysId={sys.id} back={back} />}
          <div className="card">
            <h2>Standard activities</h2>
            <p className="small">FISMA and DoD expect some controls to be exercised or reviewed on a fixed cycle: contingency and incident response plan tests, the annual control assessment, plan reviews, account, privilege and audit record reviews, and training checks. SP 800-53 leaves the frequency to the organization; these start at 12 months (audit record review monthly, visitor records quarterly) and can be changed per activity.</p>
            {suggest.length ? (
              <>
                <p className="small">{suggest.length} standard activit{suggest.length === 1 ? "y matches" : "ies match"} this system&apos;s selected controls: {suggest.map((t) => controlAcronym(t.control)).join(", ")}.</p>
                {edit && <form action={addStandardReviews}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="pri">Add {suggest.length} standard activit{suggest.length === 1 ? "y" : "ies"}</button></form>}
              </>
            ) : <p className="small mut">Every standard activity for the selected controls is tracked.</p>}
          </div>
        </div>
      )}

      <div className="card tight">
        <h2 style={{ padding: "14px 16px 0" }}>Activities</h2>
        <div className="tw"><table>
          <thead><tr><th scope="col">Activity</th><th scope="col">Control</th><th scope="col">Every</th><th scope="col">Owner</th><th scope="col">Last done</th><th scope="col">Next due</th><th scope="col">State</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className={r.active ? undefined : "dim"}>
              <td className="small"><b>{r.title}</b>{r.notes && <div className="mut" style={{ maxWidth: 320 }}>{r.notes.slice(0, 140)}</div>}</td>
              <td className="small nowrap">{r.control_id ? <Link href={ctl(r.control_id)}>{controlAcronym(r.control_id)}</Link> : "—"}</td>
              <td className="small nowrap">{r.months} mo</td>
              <td className="small">{r.owner_role}</td>
              <td className="small nowrap">{r.last_done ?? <span className="mut">never</span>}{r.lastEvent && <div><Chip v={r.lastEvent.outcome} tone={OUT_TONE[r.lastEvent.outcome]} /></div>}</td>
              <td className="small nowrap">{r.state.due}<div className="mut">{r.state.days < 0 ? `${-r.state.days} days late` : r.state.days === 0 ? "today" : `in ${r.state.days} days`}</div></td>
              <td><Chip v={r.state.state} tone={TONE[r.state.state]} /></td>
              <td className="nowrap">
                {rec && r.active ? <Link className="btn sm pri" href={`${back}?record=${r.id}`}>Record</Link> : null}{" "}
                {edit && <Link className="btn sm" aria-label={`Edit ${r.title}`} href={`${back}?edit=${r.id}`}>Edit</Link>}{" "}
                {can(["ISSM", "ISSO", "SO"]) && <form action={deleteReview} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="review_id" value={r.id} /><button className="sm danger" aria-label={`Delete ${r.title}`}>Delete</button></form>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
        {!list.length && <div className="empty">No recurring activities tracked yet. Add the standard set or your own.</div>}
      </div>

      {history.length > 0 && (
        <div className="card">
          <h2>History</h2>
          <table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Activity</th><th scope="col">Outcome</th><th scope="col">Summary</th><th scope="col">Evidence</th><th scope="col">Recorded by</th></tr></thead>
            <tbody>{history.map((e) => {
              const r = list.find((x) => x.id === e.review_id);
              return <tr key={e.id}><td className="nowrap">{e.done_on}</td><td>{r?.title}</td><td><Chip v={e.outcome} tone={OUT_TONE[e.outcome]} />{e.poam_id && <div><Link href={`/systems/${sys.id}/poam/${e.poam_id}`}>POA&amp;M #{e.poam_id}</Link></div>}</td><td style={{ whiteSpace: "pre-wrap", maxWidth: 420 }}>{e.summary}</td><td>{e.artifact_id && e.artifact_title ? <a href={`/api/artifacts/${e.artifact_id}`}>{e.artifact_title}</a> : "—"}</td><td>{e.recorded_by_name ?? "—"}<div className="mut">{e.recorded_at.slice(0, 10)}</div></td></tr>;
            })}</tbody></table>
        </div>
      )}
    </>
  );
}
