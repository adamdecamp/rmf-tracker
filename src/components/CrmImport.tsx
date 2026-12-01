import { providersFor, storedCrm, crmPreview, PROVIDER_PREFIX, type CrmChange } from "@/lib/crm";
import { controlAcronym } from "@/lib/emass-core";
import { uploadCrm, applyCrmAction, saveProviderAction } from "@/app/actions";
import { Back, Chip, Hidden, fmtDate, KeyedSelect } from "@/components/ui";
import { providerMarketplace, mktOptions, mktStatus } from "@/lib/fedramp-mkt";
import { getSystem, overallImpact } from "@/lib/systems";

const RESP: Record<string, string> = { inherited: "Inherited", shared: "Shared", customer: "Customer", na: "Not applicable" };
const tone = (r: string) => (r === "inherited" ? "ok" : r === "shared" ? "warn" : undefined);

export function CrmImport({ sysId, userId, back, edit, sp }: { sysId: number; userId: number; back: string; edit: boolean; sp: Record<string, string> }) {
  const providers = providersFor(sysId);
  const sys = getSystem(sysId);
  const mkt = new Map(providerMarketplace(sysId, sys ? overallImpact(sys) : null).map((p) => [p.id, p.check]));
  const mktLoaded = mktStatus().n > 0;
  const imp = edit && sp.crm ? storedCrm(sysId, Number(sp.crm), userId) : null;
  const chosen = sp.provider?.startsWith(PROVIDER_PREFIX) ? Number(sp.provider.slice(PROVIDER_PREFIX.length)) : null;
  const plan: CrmChange[] = imp ? crmPreview(sysId, imp, chosen) : [];
  const count = (a: string) => plan.filter((c) => c.action === a).length;
  const updates = plan.filter((c) => c.action === "Update");
  return (
    <div className="card" id="crm">
      <h2>Cloud provider inheritance (customer responsibility matrix)</h2>
      <p className="small">For systems hosted on a FedRAMP or DoD authorized cloud service. Import the provider&apos;s customer responsibility matrix (CRM), as .xlsx or .csv: the FedRAMP CRM worksheet (&ldquo;Can Be Inherited from CSP&rdquo;), the CIS worksheet (Inherited / Shared / Provided by Customer columns), or any matrix with a Control ID and a responsibility column. Inherited controls become Common, shared ones Hybrid, and customer ones System-Specific. The customer responsibility text is kept on each control. Only controls selected for this system change, and controls inherited from an internal common control provider are left alone.</p>
      {providers.length > 0 && (
        <table className="small">
          <thead><tr><th scope="col">Provider</th><th scope="col">Authorization</th><th scope="col">FedRAMP Marketplace</th><th scope="col">Matrix</th><th scope="col" className="num">Controls</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{providers.map((p) => (
            <tr key={p.id}><td><b>{p.name}</b></td><td>{p.authorization || <span className="mut">—</span>}</td>
              <td>{p.fedramp_id ? <><span className="mono">{p.fedramp_id}</span> <Chip v={mkt.get(p.id)!.state} tone={mkt.get(p.id)!.tone} /><div className="mut">{mkt.get(p.id)!.text}</div></> : <span className="mut">No FedRAMP ID</span>}</td><td>{p.crm_filename || "—"}{p.imported_at && <div className="mut">{fmtDate(p.imported_at)}</div>}</td><td className="num">{p.controls}</td>
              <td>{edit && <details><summary className="small">Edit</summary><form action={saveProviderAction} style={{ marginTop: 6 }}><Back to={`${back}#crm`} /><Hidden name="system_id" value={sysId} /><Hidden name="provider_id" value={p.id} />
                <label className="f">Name<input name="name" required defaultValue={p.name} /></label><label className="f">Authorization<input name="authorization" defaultValue={p.authorization} /></label>
                <label className="f">FedRAMP package ID<input name="fedramp_id" defaultValue={p.fedramp_id} list={mktLoaded ? "mkt-ids" : undefined} placeholder="e.g. FR1234567890, from marketplace.fedramp.gov" /></label><button className="sm">Save</button></form></details>}</td></tr>
          ))}</tbody>
        </table>
      )}
      {edit && mktLoaded && providers.length > 0 && <datalist id="mkt-ids">{mktOptions().map((o) => <option key={o.id} value={o.id}>{`${o.cso} (${o.csp}): ${o.status}`}</option>)}</datalist>}
      {edit && (
        <form action={uploadCrm} className="row" style={{ marginTop: 8 }}>
          <Back to={`${back}#crm`} /><Hidden name="system_id" value={sysId} />
          <label className="f" style={{ flex: 2 }}>Responsibility matrix<input type="file" name="file" required accept=".xlsx,.csv,.tsv,.txt" /></label>
          <label className="f">For provider<KeyedSelect name="provider_id" defaultValue=""><option value="">A new provider</option>{providers.map((p) => <option key={p.id} value={`${PROVIDER_PREFIX}${p.id}`}>{p.name}</option>)}</KeyedSelect></label>
          <button className="auto" style={{ marginBottom: 10 }}>Preview</button>
        </form>
      )}
      {sp.crm && !imp && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already applied. Upload the file again.</p>}
      {imp && (
        <div style={{ borderTop: "1px solid var(--line)", marginTop: 10, paddingTop: 10 }}>
          <p className="small"><b>{imp.filename}</b>{imp.data.sheet && ` · sheet "${imp.data.sheet}"`} · {imp.data.controls.length} controls read from columns {imp.data.columns.map((c) => `"${c}"`).join(", ")}.</p>
          <p className="small">
            <Chip v={`${count("Update")} to change`} tone="info" /> <Chip v={`${count("Unchanged")} already match`} /> <Chip v={`${count("Not selected")} not selected for this system`} /> {count("Internal provider") > 0 && <Chip v={`${count("Internal provider")} inherited internally (left alone)`} />} {count("Not applicable") > 0 && <Chip v={`${count("Not applicable")} marked not applicable by the provider`} tone="warn" />}
          </p>
          {imp.data.skipped.length > 0 && <details><summary className="small">{imp.data.skipped.length} row(s) skipped</summary><ul className="small">{imp.data.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
          {updates.length > 0 && (
            <div className="tw" style={{ maxHeight: 360 }}><table className="small">
              <thead><tr><th scope="col">Control</th><th scope="col">Matrix says</th><th scope="col">Designation</th><th scope="col">Customer responsibility</th></tr></thead>
              <tbody>{updates.map((c) => (
                <tr key={c.id}><td className="mono nowrap">{controlAcronym(c.id)}</td><td><Chip v={RESP[c.resp]} tone={tone(c.resp)} /></td>
                  <td className="nowrap">{c.fromType} → <b>{c.type}</b>{c.setImplemented && <div className="mut">Planned → Implemented (by the provider)</div>}</td>
                  <td>{c.customer ? c.customer.slice(0, 160) + (c.customer.length > 160 ? "…" : "") : <span className="mut">—</span>}</td></tr>
              ))}</tbody>
            </table></div>
          )}
          {plan.filter((c) => c.action === "Not applicable").length > 0 && <p className="small">The provider marks {plan.filter((c) => c.action === "Not applicable").map((c) => controlAcronym(c.id)).join(", ")} not applicable; they are not changed. Review whether they apply to this system.</p>}
          <form action={applyCrmAction} style={{ marginTop: 8 }}>
            <Back to={`${back}?crm=${imp.id}${sp.provider ? `&provider=${encodeURIComponent(sp.provider)}` : ""}#crm`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={imp.id} />
            {chosen ? <><Hidden name="provider_id" value={chosen} /><p className="small">Applying for <b>{providers.find((p) => p.id === chosen)?.name}</b>.</p><label className="f">Authorization (optional update)<input name="authorization" placeholder="Leave blank to keep" /></label></> : (
              <div className="row">
                <label className="f" style={{ flex: 2 }}>Provider name<input name="provider_name" required placeholder="For example: AWS GovCloud (US)" /></label>
                <label className="f" style={{ flex: 2 }}>Authorization<input name="authorization" placeholder="For example: FedRAMP High P-ATO; DoD IL5 PA" /></label>
              </div>
            )}
            <button className="pri">Apply the matrix ({count("Update")} change{count("Update") === 1 ? "" : "s"}; responsibilities recorded on {count("Update") + count("Unchanged")})</button>
          </form>
        </div>
      )}
    </div>
  );
}
