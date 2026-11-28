import { createSystem } from "@/app/actions";
import { requireUser } from "@/lib/auth";
import { SYSTEM_ROLES } from "@/lib/rmf";
import { REVS } from "@/lib/rev";
import { Back, Flash, Select } from "@/components/ui";

export const metadata = { title: "Register a system" };

export default async function NewSystem({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  return (
    <>
      <div className="head"><div><h1>Register a system</h1><div className="sub">Creates the authorization boundary record and starts the Prepare step.</div></div></div>
      <Flash sp={sp} />
      <form action={createSystem} className="card" style={{ maxWidth: 720 }}>
        <Back to="/systems/new" />
        <div className="row">
          <label className="f" style={{ flex: 3 }}>System name<input name="name" required /></label>
          <label className="f">Acronym<input name="acronym" /></label>
        </div>
        <div className="row">
          <label className="f">System type<Select name="system_type" required value="Major Application" options={["Major Application", "General Support System", "Enclave", "Cloud Service", "Platform IT", "Operational Technology", "Common Control Provider"]} /></label>
          <label className="f">Your role on this system<Select name="my_role" required value="SO" options={SYSTEM_ROLES.map((r) => ({ v: r.id, l: `${r.id} — ${r.name}` }))} /></label>
        </div>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 12 }}>
          <legend className="small" style={{ fontWeight: 700 }}>NIST SP 800-53 revision</legend>
          {REVS.map((r) => <label key={r.id} className="chk"><input type="radio" name="control_rev" value={r.id} defaultChecked={r.id === "rev5"} required /> <span><b>{r.name}.</b> <span className="mut">{r.note}</span></span></label>)}
          <p className="small mut" style={{ margin: 0 }}>The revision can be changed later only while no controls are selected.</p>
        </fieldset>
        <label className="f">Description<textarea name="description" /></label>
        <label className="chk"><input type="checkbox" name="is_ccp" /> This is a common control provider (offers controls for other systems to inherit)</label>
        <button className="pri">Create system</button>
      </form>
    </>
  );
}
