"use client";
import { useRef, useState } from "react";
import { KeyedSelect } from "@/components/ui";

type Opt = { v: string; l: string };
export type WizardOptions = {
  types: string[]; lifecycles: string[]; roles: Opt[]; revs: { id: string; name: string; note: string }[];
  classifications: string[]; networks: string[]; cloudModels: string[]; cloudLevels: string[]; operators: string[];
  units: Opt[]; users: Opt[]; canAssign: boolean;
  /** The agency question's choices (N/A first), and the known frameworks each agency or its department issues. */
  agencies: Opt[]; agencyFrameworks: Record<string, string[]>;
};

const STEPS = ["The system", "Where it runs", "People", "Controls and FedRAMP", "Review"] as const;

/**
 * Registering a system, one step at a time. Every step is in one form (so going back keeps what was entered); Next checks only
 * the current step's fields, and the last step shows what will be created before anything is saved.
 */
export function RegisterSystemWizard({ action, o }: { action: (fd: FormData) => void | Promise<void>; o: WizardOptions }) {
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState(0);
  const [summary, setSummary] = useState<[string, string][]>([]);
  const [cloud, setCloud] = useState(false);
  const [agency, setAgency] = useState("");
  const suggested = o.agencyFrameworks[agency] ?? [];
  const form = useRef<HTMLFormElement>(null);
  const panel = (i: number) => form.current?.querySelector<HTMLElement>(`[data-step="${i}"]`);

  const valid = (i: number) => {
    const fields = panel(i)?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea") ?? [];
    for (const f of fields) if (!f.checkValidity()) { f.reportValidity(); return false; }
    return true;
  };
  const go = (to: number) => {
    if (to > step && !valid(step)) return;
    if (to === STEPS.length - 1) setSummary(review());
    setStep(to); setSeen((s) => Math.max(s, to));
    form.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const review = (): [string, string][] => {
    const fd = new FormData(form.current!);
    const v = (k: string) => String(fd.get(k) ?? "").trim();
    const label = (k: string, list: Opt[]) => list.find((x) => x.v === v(k))?.l ?? "";
    const rows: [string, string][] = [
      ["Name", `${v("name")}${v("acronym") ? ` (${v("acronym")})` : ""}`], ["Type", `${v("system_type")}${fd.get("is_ccp") ? ", common control provider" : ""}`],
      ["Life cycle phase", v("lifecycle")], ["Agency supported", label("supported_agency", o.agencies)], ["Description", v("description")], ["Mission", v("mission")],
      ["Classification", v("classification")], ["Networks", fd.getAll("networks").join(", ")], ["National security system", fd.get("nss") ? "Yes" : "No"],
      ["Cloud", [v("cloud_model"), v("cloud_level"), v("cloud_provider")].filter(Boolean).join(" · ")], ["Operated by", v("operated_by")],
      ["Organization unit", label("org_unit_id", o.units)], ["Your role", label("my_role", o.roles)],
      ["System owner", label("role_SO", o.users)], ["ISSM", label("role_ISSM", o.users)], ["ISSO", label("role_ISSO", o.users)], ["Authorizing official", label("role_AO", o.users)],
      ["SP 800-53", o.revs.find((r) => r.id === v("control_rev"))?.name ?? ""],
      ["FedRAMP profile", [v("fr_type"), v("fr_path") && `${v("fr_path")} path`, v("fr_class") && `Class ${v("fr_class")}`].filter(Boolean).join(", ")],
    ];
    return rows.filter(([, x]) => x);
  };

  const show = (i: number) => ({ display: step === i ? "block" : "none" });
  return (
    <form ref={form} action={action} className="card" style={{ maxWidth: 820 }} noValidate={false}>
      <input type="hidden" name="_back" value="/systems/new" />
      <ol className="steps" aria-label="Registration steps" style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: "0 0 14px", flexWrap: "wrap" }}>
        {STEPS.map((t, i) => (
          <li key={t}><button type="button" className={`btn sm ${i === step ? "on" : ""}`} disabled={i > seen} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>{i + 1}. {t}</button></li>
        ))}
      </ol>

      <section data-step={0} style={show(0)} aria-label="The system">
        <h2>1. The system</h2>
        <p className="small mut">Its name and purpose: what the authorization boundary covers (P-8, P-16).</p>
        <div className="row">
          <label className="f" style={{ flex: 3 }}>System name<input name="name" required /></label>
          <label className="f">Acronym<input name="acronym" /></label>
        </div>
        <div className="row">
          <label className="f">System type<KeyedSelect name="system_type" defaultValue="Major Application" required>{o.types.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></label>
          <label className="f">Life cycle phase<KeyedSelect name="lifecycle" defaultValue="Initiation">{o.lifecycles.filter((l) => l !== "Disposed").map((l) => <option key={l}>{l}</option>)}</KeyedSelect></label>
        </div>
        <label className="f">Description<textarea name="description" rows={3} placeholder="What the system does and who uses it" /></label>
        <label className="f">Mission or business function supported<textarea name="mission" rows={2} /></label>
        <label className="f">Agency the system supports
          <KeyedSelect name="supported_agency" defaultValue="" required onChange={(e) => setAgency(e.target.value)}>
            <option value="" disabled>Choose an agency, or N/A</option>
            {o.agencies.map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}
          </KeyedSelect>
          <span className="hint">Choose N/A for a commercial, state or internal system that supports no particular federal agency.</span>
        </label>
        {suggested.length > 0 && (
          <p className="small mut" style={{ marginTop: -4 }}>Frameworks this agency or its department issues, to consider: {suggested.join("; ")}. After the system is created, its Prepare step links to deciding whether each applies.</p>
        )}
        <label className="chk"><input type="checkbox" name="is_ccp" /> This is a common control provider (offers controls for other systems to inherit)</label>
      </section>

      <section data-step={1} style={show(1)} aria-label="Where it runs">
        <h2>2. Where it runs</h2>
        <p className="small mut">The registration profile (P-18). It drives the checks RAMP runs later, such as the NSS baseline or a DISN connection approval; you can finish it on the Prepare step.</p>
        <div className="row">
          <label className="f">Highest classification of the data<KeyedSelect name="classification" defaultValue=""><option value="">Not yet known</option>{o.classifications.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
          <label className="f">Operated by<KeyedSelect name="operated_by" defaultValue=""><option value="">—</option>{o.operators.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
          {o.units.length > 0 && <label className="f">Organization unit<KeyedSelect name="org_unit_id" defaultValue=""><option value="">—</option>{o.units.map((u) => <option key={u.v} value={u.v}>{u.l}</option>)}</KeyedSelect></label>}
        </div>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", marginBottom: 10 }}>
          <legend className="small" style={{ fontWeight: 700 }}>Networks it connects to</legend>
          <div className="row" style={{ flexWrap: "wrap" }}>{o.networks.map((n) => <label key={n} className="chk small" style={{ width: 230 }}><input type="checkbox" name="networks" value={n} /> {n}</label>)}</div>
        </fieldset>
        <label className="chk"><input type="checkbox" name="nss" /> National security system (44 U.S.C. 3552): CNSSI 1253 applies</label>
        <div className="row">
          <label className="f">Cloud service model<KeyedSelect name="cloud_model" defaultValue="" onChange={(e) => setCloud(!!e.target.value)}><option value="">Not cloud-hosted</option>{o.cloudModels.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
          <label className="f">Impact level or FedRAMP baseline<KeyedSelect name="cloud_level" defaultValue=""><option value="">—</option>{o.cloudLevels.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
          <label className="f">Cloud service offering<input name="cloud_provider" placeholder="e.g. AWS GovCloud (US)" /></label>
        </div>
      </section>

      <section data-step={2} style={show(2)} aria-label="People">
        <h2>3. People</h2>
        <p className="small mut">Your own role on the system, and the key roles if you know who holds them. Anyone else asks for access under Request access.</p>
        <label className="f">Your role on this system<KeyedSelect name="my_role" defaultValue="SO" required>{o.roles.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}</KeyedSelect></label>
        {o.canAssign ? <>
          <div className="row">
            {(["SO", "ISSM"] as const).map((r) => <label key={r} className="f">{r === "SO" ? "System owner" : "ISSM"}<KeyedSelect name={`role_${r}`} defaultValue=""><option value="">— not now</option>{o.users.map((u) => <option key={u.v} value={u.v}>{u.l}</option>)}</KeyedSelect></label>)}
          </div>
          <div className="row">
            {(["ISSO", "AO"] as const).map((r) => <label key={r} className="f">{r === "ISSO" ? "ISSO" : "Authorizing official"}<KeyedSelect name={`role_${r}`} defaultValue=""><option value="">— not now</option>{o.users.map((u) => <option key={u.v} value={u.v}>{u.l}</option>)}</KeyedSelect></label>)}
          </div>
          <p className="small mut" style={{ margin: 0 }}>Assigning roles to others takes the system owner or ISSM role on the system (or an administrator); if you take another role, these are skipped.</p>
        </> : <p className="small mut">Once the system exists, its system owner or ISSM assigns the other roles on the Prepare step.</p>}
      </section>

      <section data-step={3} style={show(3)} aria-label="Controls and FedRAMP">
        <h2>4. Controls and FedRAMP</h2>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 12 }}>
          <legend className="small" style={{ fontWeight: 700 }}>NIST SP 800-53 revision</legend>
          {o.revs.map((r) => <label key={r.id} className="chk"><input type="radio" name="control_rev" value={r.id} defaultChecked={r.id === "rev5"} required /> <span><b>{r.name}.</b> <span className="mut">{r.note}</span></span></label>)}
          <p className="small mut" style={{ margin: 0 }}>It can be changed later only while no controls are selected. The baseline is chosen on the Select step, after categorization.</p>
        </fieldset>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px" }}>
          <legend className="small" style={{ fontWeight: 700 }}>FedRAMP certification profile (cloud service offerings only)</legend>
          {!cloud && <p className="small mut" style={{ marginTop: 0 }}>Leave blank unless this is a cloud service offering seeking or holding FedRAMP certification.</p>}
          <div className="row">
            <label className="f">Type<KeyedSelect name="fr_type" defaultValue=""><option value="">—</option><option>Rev5</option><option>20x</option></KeyedSelect></label>
            <label className="f">Path<KeyedSelect name="fr_path" defaultValue=""><option value="">—</option><option>Program</option><option>Agency</option></KeyedSelect></label>
            <label className="f">Class<KeyedSelect name="fr_class" defaultValue=""><option value="">—</option>{["A", "B", "C", "D"].map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
          </div>
        </fieldset>
      </section>

      <section data-step={4} style={show(4)} aria-label="Review">
        <h2>5. Review</h2>
        <p className="small mut">Nothing is saved until you create the system. Everything here can be changed later on the Prepare step.</p>
        <table className="small"><tbody>{summary.map(([k, v]) => <tr key={k}><th scope="row" style={{ width: 200, textAlign: "left" }}>{k}</th><td style={{ whiteSpace: "pre-wrap" }}>{v}</td></tr>)}</tbody></table>
        <p className="small">Next, RAMP opens the system with its RMF steps: categorize it from its information types (C-2), then select a baseline.</p>
      </section>

      <div className="actions" style={{ marginTop: 14 }}>
        {step > 0 && <button key="back" type="button" className="sm" onClick={(e) => { e.preventDefault(); go(step - 1); }}>Back</button>}
        {/* Distinct keys: React re-renders during the click, and a reused element turned into the submit button would submit the form
            with that same click, skipping the review. preventDefault guards the same thing. */}
        {step < STEPS.length - 1
          ? <button key="next" type="button" className="pri" onClick={(e) => { e.preventDefault(); go(step + 1); }}>Next</button>
          : <button key="create" type="submit" className="pri">Create the system</button>}
      </div>
    </form>
  );
}
