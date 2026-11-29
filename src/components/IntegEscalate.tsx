import { integIncidentAction, integBulkAction } from "@/app/actions";
import { CATEGORIES, IMPACTS } from "@/lib/incident-core";
import { Back, Hidden, KeyedSelect } from "@/components/ui";

/**
 * Escalate security tool alerts into an incident: a new record (the person chooses the category, impact and PII flag,
 * because the reporting deadline follows them) or an open incident on the same system. With `formId`, the alerts are
 * checkboxes elsewhere on the page that point at this form; otherwise `findingId` is the one alert.
 */
export function EscalateForm({ systemId, back, findingId, formId, draft, open, children, bulk }: {
  systemId: number; back: string; findingId?: number; formId?: string; children?: React.ReactNode;
  /** On the findings list: the form posts to the bulk action, which also handles escalation. */
  bulk?: boolean;
  draft?: { title: string; description: string; affected: string; detected_at: string | null };
  open: { id: number; title: string; category: number; stage: string }[];
}) {
  return (
    <form action={bulk ? integBulkAction : integIncidentAction} id={formId}>
      <Back to={back} /><Hidden name="system_id" value={systemId} />{findingId && <Hidden name="finding_id" value={findingId} />}
      <label className="f">Incident title<input name="title" defaultValue={draft?.title} placeholder={draft ? undefined : "Blank: taken from the first selected alert"} maxLength={200} /></label>
      <div className="row">
        <label className="f">Category (CJCSM 6510.01B)<KeyedSelect name="category" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {CATEGORIES.map((c) => <option key={c.cat} value={c.cat}>CAT {c.cat}: {c.name}</option>)}
        </KeyedSelect></label>
        <label className="f">Impact<KeyedSelect name="impact" required defaultValue=""><option value="" disabled>Choose…</option>{IMPACTS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
      </div>
      <div className="row">
        <label className="f">Detected (UTC)<input type="datetime-local" name="detected_at" defaultValue={draft?.detected_at?.slice(0, 16) ?? ""} /></label>
        <label className="small" style={{ alignSelf: "end", marginBottom: 12 }}><input type="checkbox" name="pii" /> PII involved</label>
      </div>
      {draft && <>
        <label className="f">Affected<textarea name="affected" rows={2} defaultValue={draft.affected} /></label>
        <label className="f">Description<textarea name="description" rows={4} defaultValue={draft.description} /></label>
      </>}
      <p className="small mut" style={{ marginTop: 0 }}>
        The reporting deadline follows the category and PII flag, so they are never taken from a tool&apos;s severity. CAT 8 (Investigating) fits an event still under analysis.
        {!draft && " Blank fields are filled from the selected alerts; detection time is the earliest alert."}
      </p>
      <div className="actions">
        <button className="pri sm" name={bulk ? "bulk_op" : "op"} value="new">Record a new incident</button>
        {open.length > 0 && <>
          <label className="small">or add to <KeyedSelect name="incident_id" defaultValue="" aria-label="Open incident to add the alerts to"><option value="">Choose an open incident…</option>{open.map((i) => <option key={i.id} value={i.id}>#{i.id} CAT {i.category} {i.title.slice(0, 60)} ({i.stage})</option>)}</KeyedSelect></label>
          <button className="sm" name={bulk ? "bulk_op" : "op"} value="attach" formNoValidate>Add to incident</button>
        </>}
      </div>
      {children}
    </form>
  );
}
