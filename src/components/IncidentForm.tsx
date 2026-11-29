import { CATEGORIES, IMPACTS, type Incident } from "@/lib/incidents";
import { saveIncident } from "@/app/actions";
import { Back, Hidden, KeyedSelect } from "@/components/ui";

const local = (iso: string | null | undefined) => (iso ? iso.slice(0, 16) : new Date().toISOString().slice(0, 16));

export function IncidentForm({ sysId, i, back, disabled }: { sysId: number; i?: Incident; back: string; disabled?: boolean }) {
  return (
    <form action={saveIncident}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{i && <Hidden name="incident_id" value={i.id} />}
      <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0 }}>
        <label className="f">Title<input name="title" required maxLength={200} defaultValue={i?.title} placeholder="Short description, for example: Ransomware on file server FS01" /></label>
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Category (DoD CAT)<KeyedSelect name="category" defaultValue={i?.category ?? 8}>{CATEGORIES.map((c) => <option key={c.cat} value={c.cat}>CAT {c.cat} — {c.name} ({c.kind})</option>)}</KeyedSelect></label>
          <label className="f">Impact<KeyedSelect name="impact" defaultValue={i?.impact ?? "Moderate"}>{IMPACTS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
          <label className="f">Detected (UTC)<input type="datetime-local" name="detected_at" required defaultValue={local(i?.detected_at)} /></label>
        </div>
        <label className="chk"><input type="checkbox" name="pii" defaultChecked={!!i?.pii} /> <span>Personally identifiable information may be involved (a possible breach: report within 1 hour, and tell the privacy officer)</span></label>
        <label className="f">What happened<textarea name="description" defaultValue={i?.description} placeholder="How it was detected, what was observed, current understanding" /></label>
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Affected hosts, accounts and data<input name="affected" defaultValue={i?.affected} /></label>
          <label className="f">Related controls<input name="affected_controls" defaultValue={i?.affected_controls} placeholder="SI-3, AC-2" /></label>
        </div>
        {i && (
          <>
            <label className="f">Root cause<textarea name="root_cause" defaultValue={i.root_cause} style={{ minHeight: 50 }} /></label>
            <label className="f">Lessons learned (IR-4)<textarea name="lessons" defaultValue={i.lessons} style={{ minHeight: 50 }} placeholder="What to change in procedures, training or controls" /></label>
          </>
        )}
        <button className="pri">{i ? "Save incident" : "Record incident"}</button>
      </fieldset>
    </form>
  );
}
