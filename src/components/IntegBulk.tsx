import { KeyedSelect } from "./ui";

/**
 * Decisions for the findings selected on a system's list, the same ones a finding's own page offers. Rendered inside the
 * list's one form, whose action is the bulk action: each button names its operation in bulk_op, so the form works the
 * same with or without the browser running the page's scripts.
 */
export function BulkTriage({ people, poam }: { people: { id: number; display_name: string }[]; poam: boolean }) {
  const btn = (op: string, label: string, primary = false) => <button className={`sm${primary ? " pri" : ""}`} name="bulk_op" value={op} formNoValidate>{label}</button>;
  return (
    <fieldset style={{ border: 0, padding: 0, margin: "10px 0 0" }}>
      <legend className="small"><b>Decide for the selected findings</b></legend>
      <div className="row">
        <label className="f">Owner<KeyedSelect name="bulk_owner" defaultValue=""><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</KeyedSelect></label>
        <label className="f">Due<input type="date" name="bulk_due" /></label>
      </div>
      <div className="actions">{btn("assign", "Assign owner and due date", true)}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <label className="f">Note (why, or how it was verified)<input name="bulk_note" maxLength={2000} /></label>
        <label className="f">Exception expires<input type="date" name="bulk_until" min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} /></label>
      </div>
      <div className="actions">
        {btn("exception", "Record exception")}
        {btn("false-positive", "Mark false positive")}
        {btn("verify", "Verify fixed")}
        {poam && btn("poam", "Raise POA&M items")}
      </div>
      <p className="small mut" style={{ margin: "6px 0 0" }}>
        Each finding is checked as on its own page: an exception needs a note and a future expiry, a false positive needs a note,
        and a finding can be verified only when no source still reports it. Findings that don&apos;t qualify are skipped and listed.
      </p>
    </fieldset>
  );
}
