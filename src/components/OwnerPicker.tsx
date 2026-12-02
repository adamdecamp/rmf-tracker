import { assignable, ownerChoices, ownerName } from "@/lib/assign";
import { assignAction } from "@/app/actions";
import { Back, Hidden, KeyedSelect } from "@/components/ui";

/** Name (or change) who owns a POA&M item or a control. */
export function OwnerPicker({ systemId, back, kind, poamId, controlId, ownerId, canEdit, what }: { systemId: number; back: string; kind: "poam" | "control"; poamId?: number; controlId?: string; ownerId: number | null; canEdit: boolean; what: string }) {
  const people = assignable(systemId);
  // The current owner, if their account was disabled or their role removed, so the picker doesn't read "No owner".
  const gone = ownerChoices(systemId, ownerId).filter((p) => !people.some((x) => x.id === p.id));
  const current = ownerName(ownerId);
  return (
    <div className="card">
      <h2>Owner</h2>
      <p className="small" style={{ marginTop: 0 }}>{current ? <><b>{current}</b> owns this {what}; it appears on their My work page and in their reminders.</> : <span className="mut">No one owns this {what} yet.</span>}</p>
      {canEdit && (
        <form action={assignAction} className="actions">
          <Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="kind" value={kind} />{poamId && <Hidden name="poam_id" value={poamId} />}{controlId && <Hidden name="control_id" value={controlId} />}
          <KeyedSelect name="owner_id" aria-label={`Owner of this ${what}`} defaultValue={ownerId ?? ""}><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name} ({p.roles.split(",").join(", ")})</option>)}{gone.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</KeyedSelect>
          <button className="sm">Save owner</button>
        </form>
      )}
    </div>
  );
}
