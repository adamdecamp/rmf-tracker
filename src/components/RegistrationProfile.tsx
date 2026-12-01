import { registrationPicture, CLASSIFICATIONS, NETWORKS, CRITICALITY, CLOUD_MODELS, CLOUD_LEVELS, CONNECTION_APPROVALS, OPERATORS } from "@/lib/registration";
import { saveRegistrationAction } from "@/app/actions";
import { Back, Chip, Hidden, Select, fmtDate } from "@/components/ui";

const CSSP_TONE: Record<string, string> = { Current: "ok", Expiring: "warn", Expired: "bad", "No dates": "warn", None: "" };
const CONN_TONE: Record<string, string> = { Current: "ok", Expiring: "warn", Expired: "bad", "No dates": "warn", None: "warn", Pending: "warn", "Not required": "", "Not needed": "" };

/** Registration profile (P-18): the attributes eMASS and agency FISMA inventories record, with consistency checks. */
export function RegistrationProfile({ systemId, back, edit }: { systemId: number; back: string; edit: boolean }) {
  const { reg: r, cssp, conn, checks } = registrationPicture(systemId);
  const ro = !edit;
  return (
    <form action={saveRegistrationAction} className="card" id="registration">
      <Back to={`${back}#registration`} /><Hidden name="system_id" value={systemId} />
      <h2>Registration profile (P-18)</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        The inventory attributes that eMASS and agency FISMA inventories record. The checks below compare them with each other and with the categorization and baseline.
        {r.updated_at && <> Last saved {fmtDate(r.updated_at)}.</>}
      </p>
      {checks.length > 0 && (
        <ul className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>
          {checks.map((c) => <li key={c.text}><Chip v={c.level === "red" ? "Conflict" : "Check"} tone={c.level === "red" ? "bad" : "warn"} /> {c.text}</li>)}
        </ul>
      )}
      {!checks.length && r.updated_at && <p className="small"><Chip v="Consistent" tone="ok" /> No conflicts found.</p>}
      <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="row">
          <label className="f">Highest classification processed<Select name="classification" value={r.classification} options={CLASSIFICATIONS} /></label>
          <label className="f">Mission criticality<Select name="mission_criticality" value={r.mission_criticality} options={CRITICALITY} /></label>
          <label className="f">DoD Component or agency<input name="dod_component" defaultValue={r.dod_component} placeholder="e.g. DISA, Army, DHS" /></label>
          <label className="f">Operated by<Select name="operated_by" value={r.operated_by} options={OPERATORS} /></label>
        </div>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "6px 10px 0", marginBottom: 10 }}>
          <legend className="small">Networks the system connects to</legend>
          <div className="actions" style={{ flexWrap: "wrap", gap: "2px 16px" }}>
            {NETWORKS.map((n) => <label key={n} className="chk"><input type="checkbox" name="networks" value={n} defaultChecked={r.networks.includes(n)} /> {n}</label>)}
          </div>
        </fieldset>
        <div className="actions" style={{ flexWrap: "wrap", gap: "2px 20px" }}>
          <label className="chk"><input type="checkbox" name="nss" defaultChecked={r.nss} /> National security system (44 U.S.C. 3552)</label>
          <label className="chk"><input type="checkbox" name="fisma_reportable" defaultChecked={r.fisma_reportable} /> FISMA reportable</label>
          <label className="chk"><input type="checkbox" name="hva" defaultChecked={r.hva} /> High value asset (OMB M-19-03)</label>
        </div>
        <div className="row">
          <label className="f">HVA identifier<input name="hva_id" defaultValue={r.hva_id} /></label>
          <label className="f">DITPR ID<input name="ditpr_id" defaultValue={r.ditpr_id} /></label>
          <label className="f">Agency inventory ID<input name="inventory_id" defaultValue={r.inventory_id} placeholder="FISMA inventory, SNAP or GIAP ID" /></label>
        </div>
        <div className="row">
          <label className="f">Cloud service model<Select name="cloud_model" value={r.cloud_model} options={CLOUD_MODELS} /></label>
          <label className="f">Impact level or FedRAMP baseline<Select name="cloud_level" value={r.cloud_level} options={CLOUD_LEVELS} /></label>
          <label className="f">Cloud service offering<input name="cloud_provider" defaultValue={r.cloud_provider} placeholder="e.g. AWS GovCloud (US)" /></label>
        </div>
        <div className="row">
          <label className="f">FedRAMP 2026 certification type<Select name="fr_type" value={r.fr_type} options={["Rev5", "20x"]} /></label>
          <label className="f">Certification path<Select name="fr_path" value={r.fr_path} options={["Program", "Agency"]} /></label>
          <label className="f">Certification class<Select name="fr_class" value={r.fr_class} options={["A", "B", "C", "D"]} /></label>
          <label className="f">FedRAMP ID of this offering<input name="fr_id" defaultValue={r.fr_id} placeholder="FR1234567890" /></label>
          <label className="f" style={{ flex: 2 }}>Certification Package Overview URI<input name="fr_cpo_uri" defaultValue={r.fr_cpo_uri} placeholder="https://… (FRC-CSO-PKG; the Security Decision Record points to it)" /></label>
        </div>
        <p className="small mut" style={{ marginTop: -4 }}>The FedRAMP certification profile under the Consolidated Rules for 2026 (FRD-CPF). With all three set, the FedRAMP 2026 page lists the rules that apply. The rules don&apos;t map classes to impact levels, so the class isn&apos;t inferred.</p>
        <div className="row">
          <label className="f">CSSP (DoDI 8530.01)<input name="cssp_provider" defaultValue={r.cssp_provider} placeholder="Cybersecurity service provider" /></label>
          <label className="f">Agreement signed<input type="date" name="cssp_signed" defaultValue={r.cssp_signed ?? ""} /></label>
          <label className="f">Agreement expires<input type="date" name="cssp_expires" defaultValue={r.cssp_expires ?? ""} /></label>
          <div className="f"><span>CSSP status</span><div style={{ paddingTop: 6 }}><Chip v={cssp.status === "None" ? "Not aligned" : cssp.status} tone={CSSP_TONE[cssp.status]} /></div></div>
        </div>
        <div className="row">
          <label className="f">DISN connection approval<Select name="connection_approval" value={r.connection_approval} options={CONNECTION_APPROVALS} /></label>
          <label className="f">SNAP or SGS number<input name="connection_ref" defaultValue={r.connection_ref} placeholder="Connection registration" /></label>
          <label className="f">Approval expires<input type="date" name="connection_expires" defaultValue={r.connection_expires ?? ""} /></label>
          <div className="f"><span>Connection status</span><div style={{ paddingTop: 6 }}><Chip v={conn.status === "None" ? "Not recorded" : conn.status} tone={CONN_TONE[conn.status]} /></div></div>
        </div>
      </fieldset>
      {edit && <button className="pri">Save registration profile</button>}
    </form>
  );
}
