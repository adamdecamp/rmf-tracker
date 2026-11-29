import { atoConditionAction } from "@/app/actions";
import { conditionState, conditionSummary } from "@/lib/ato-conditions-core";
import type { ConditionRow } from "@/lib/ato-conditions";
import { Back, Chip, Hidden, KeyedSelect } from "@/components/ui";

const TONE: Record<string, string> = { Met: "ok", Waived: "", Overdue: "bad", "Due soon": "warn", Open: "info", "No due date": "warn" };

/** Terms and conditions of the authorization, each tracked to a due date and closed with evidence (SP 800-37 Task R-4). */
export function AtoConditions({ sysId, list, people, back, canPlan, canAdd, isAo, canReopen }: {
  sysId: number; list: ConditionRow[]; people: { id: number; display_name: string }[]; back: string; canPlan: boolean; canAdd: boolean; isAo: boolean; canReopen: boolean;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const s = conditionSummary(list, today);
  return (
    <div className="card" id="conditions">
      <h2>Conditions of authorization</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        {list.length ? `${s.open} open (${s.overdue} past due, ${s.soon} due within 14 days), ${s.met} met. ` : ""}
        Each term or condition of the decision is tracked to its due date and closed with the evidence that it was met; only the AO or AODR can waive one.
        A decision&apos;s conditions are listed here automatically, one per line.
      </p>
      {list.map((c) => {
        const st = conditionState(c, today);
        const open = c.status === "Open";
        return (
          <div key={c.id} style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}>
            <div className="actions" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ whiteSpace: "pre-wrap" }}>{c.text}</div>
              <Chip v={st} tone={TONE[st]} />
            </div>
            <div className="small mut">{c.due_date ? `Due ${c.due_date}` : "No due date"}{c.owner ? ` · owner ${c.owner}` : ""}{!open && c.closed_on ? ` · ${c.status.toLowerCase()} ${c.closed_on}${c.closer ? ` by ${c.closer}` : ""}` : ""}</div>
            {!open && c.evidence && <div className="small" style={{ whiteSpace: "pre-wrap" }}>{c.status === "Waived" ? "Reason: " : "Evidence: "}{c.evidence}</div>}
            {open && canPlan && (
              <details style={{ marginTop: 4 }}>
                <summary className="small">Update</summary>
                <form action={atoConditionAction} style={{ marginTop: 6 }} key={c.updated_at}>
                  <Back to={`${back}#conditions`} /><Hidden name="condition_id" value={c.id} />
                  <div className="row">
                    <label className="f">Due date<input type="date" name="due_date" defaultValue={c.due_date ?? ""} /></label>
                    <label className="f">Owner<KeyedSelect name="owner_id" defaultValue={c.owner_id ?? ""}><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</KeyedSelect></label>
                  </div>
                  <button className="sm" name="op" value="plan">Save due date and owner</button>
                  <div className="row" style={{ marginTop: 8 }}>
                    <label className="f" style={{ flex: 3 }}>How it was met, and where the evidence is (or, to waive, why)<textarea name="evidence" maxLength={4000} style={{ minHeight: 50 }} /></label>
                    <label className="f">On<input type="date" name="on" max={today} defaultValue={today} /></label>
                  </div>
                  <div className="actions">
                    <button className="sm" name="op" value="met">Record as met</button>
                    {isAo && <button className="sm" name="op" value="waive">Waive (AO)</button>}
                  </div>
                </form>
              </details>
            )}
            {!open && canReopen && (
              <form action={atoConditionAction} style={{ marginTop: 4 }}>
                <Back to={`${back}#conditions`} /><Hidden name="condition_id" value={c.id} />
                <button className="sm" name="op" value="reopen" aria-label={`Reopen the condition: ${c.text.slice(0, 60)}`}>Reopen</button>
              </form>
            )}
          </div>
        );
      })}
      {canAdd && (
        <form action={atoConditionAction} style={{ borderTop: list.length ? "1px solid var(--line)" : undefined, paddingTop: 8 }}>
          <Back to={`${back}#conditions`} /><Hidden name="system_id" value={sysId} /><Hidden name="op" value="add" />
          <div className="row">
            <label className="f" style={{ flex: 3 }}>Add a condition<input name="text" required maxLength={2000} placeholder="e.g. Close POA&M items 12 and 14" /></label>
            <label className="f">Due date<input type="date" name="due_date" /></label>
            <label className="f">Owner<KeyedSelect name="owner_id" defaultValue=""><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</KeyedSelect></label>
          </div>
          <button className="sm">Add condition</button>
        </form>
      )}
    </div>
  );
}
