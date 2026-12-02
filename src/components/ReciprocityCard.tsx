import { reciprocityAction } from "@/app/actions";
import { reciprocityState, acceptanceEnds, RECIPROCITY_STATUSES } from "@/lib/reciprocity-core";
import type { ReciprocityRow } from "@/lib/reciprocity";
import { Back, Chip, Hidden, KeyedSelect } from "@/components/ui";

const TONE: Record<string, string> = { Accepted: "ok", "Renewal due": "warn", Lapsed: "bad", Requested: "info", Declined: "", Withdrawn: "" };

function Fields({ r, today }: { r?: ReciprocityRow; today: string }) {
  return (
    <>
      <div className="row">
        <label className="f" style={{ flex: 2 }}>Organization<input name="organization" required maxLength={200} defaultValue={r?.organization} /></label>
        <label className="f" style={{ flex: 2 }}>Point of contact<input name="poc" maxLength={300} defaultValue={r?.poc} /></label>
        <label className="f">Status<KeyedSelect name="status" defaultValue={r?.status ?? "Requested"}>{RECIPROCITY_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
      </div>
      <div className="row">
        <label className="f">Requested on<input type="date" name="requested_on" max={today} defaultValue={r?.requested_on ?? ""} /></label>
        <label className="f">Decided on<input type="date" name="decided_on" max={today} defaultValue={r?.decided_on ?? ""} /></label>
        <label className="f">Acceptance ends<input type="date" name="expires_on" defaultValue={r?.expires_on ?? ""} /></label>
      </div>
      <label className="f">What was shared (package documents and their versions)<textarea name="basis" maxLength={4000} defaultValue={r?.basis} style={{ minHeight: 40 }} /></label>
      <label className="f">Their conditions<textarea name="conditions" maxLength={4000} defaultValue={r?.conditions} style={{ minHeight: 40 }} /></label>
      <label className="f">Notes<textarea name="notes" maxLength={4000} defaultValue={r?.notes} style={{ minHeight: 40 }} /></label>
    </>
  );
}

/** Organizations that accept this system's authorization instead of assessing it again, and until when. */
export function ReciprocityCard({ sysId, list, atoExpiration, back, edit }: { sysId: number; list: ReciprocityRow[]; atoExpiration: string | null; back: string; edit: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="card" id="reciprocity">
      <h2>Reciprocity</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Organizations that accept this system&apos;s authorization rather than assessing it again: what they were given, their conditions, and until when. An acceptance ends with its own end date or the authorization&apos;s termination date, whichever comes first.</p>
      {list.length > 0 && (
        <table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">State</th><th scope="col">Decided</th><th scope="col">Ends</th><th scope="col">Shared</th></tr></thead>
          <tbody>{list.map((r) => { const st = reciprocityState(r, atoExpiration, today); return (
            <tr key={r.id}>
              <td><b>{r.organization}</b>{r.poc && <div className="mut">{r.poc}</div>}{r.conditions && <div>Conditions: {r.conditions.slice(0, 160)}</div>}</td>
              <td><Chip v={st} tone={TONE[st]} /></td>
              <td className="nowrap">{r.decided_on ?? (r.requested_on ? `requested ${r.requested_on}` : "—")}</td>
              <td className="nowrap">{r.status === "Accepted" ? acceptanceEnds(r, atoExpiration) ?? "—" : "—"}</td>
              <td>{r.basis.slice(0, 160)}{edit && (
                <details><summary className="small">Update</summary>
                  <form action={reciprocityAction} key={r.updated_at} style={{ marginTop: 6 }}><Back to={`${back}#reciprocity`} /><Hidden name="system_id" value={sysId} /><Hidden name="reciprocity_id" value={r.id} />
                    <Fields r={r} today={today} /><button className="sm">Save</button></form>
                </details>
              )}</td>
            </tr>
          ); })}</tbody>
        </table>
      )}
      {!list.length && <p className="mut" style={{ margin: 0 }}>No organization has requested or accepted reciprocity yet.</p>}
      {edit && (
        <details style={{ marginTop: 8 }}>
          <summary className="small">Record an organization</summary>
          <form action={reciprocityAction} style={{ marginTop: 6 }}><Back to={`${back}#reciprocity`} /><Hidden name="system_id" value={sysId} />
            <Fields today={today} /><button className="sm">Record</button></form>
        </details>
      )}
    </div>
  );
}
