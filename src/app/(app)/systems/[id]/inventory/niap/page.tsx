import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { iaPicture, looksLikeIa, IA_ROLES, NIAP_STATUSES, TECH_SUGGESTIONS, type IaRow } from "@/lib/niap";
import { iaProductAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "IA products and NIAP evaluation" };

const TONE: Record<string, string> = {
  Evaluated: "ok", Waived: "ok", "Validated crypto": "ok", "Maintenance lapsed": "warn", "In evaluation": "warn", "No protection profile": "warn", "Not recorded": "warn",
  "Not evaluated": "bad", "Crypto not validated": "bad", "Waiver expired": "bad",
};

function IaForm({ sysId, back, p, comps, pick }: { sysId: number; back: string; p?: IaRow; comps: { id: number; name: string; kind: string }[]; pick?: number | undefined }) {
  return (
    <form action={iaProductAction} className="card" id="ia-form">
      <Back to={p ? `${back}?edit=${p.component_id}#ia-form` : `${back}#ia-form`} /><Hidden name="system_id" value={sysId} /><Hidden name="op" value="save" />
      <h2>{p ? `Edit ${p.name}` : "Record an IA or IA-enabled product"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        {p ? <Field label="Component"><Hidden name="component_id" value={p.component_id} /><input value={p.name} readOnly /></Field>
          : <Field label="Component" hint="From the Inventory tab"><KeyedSelect name="component_id" defaultValue={pick && comps.some((c) => c.id === pick) ? pick : ""} required><option value="">Choose a component</option>{comps.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind.toLowerCase()})</option>)}</KeyedSelect></Field>}
        <Field label="Role" hint="IA products exist for security; IA-enabled products have security functions"><KeyedSelect name="role" defaultValue={p?.role ?? "IA product"}>{IA_ROLES.map((r) => <option key={r}>{r}</option>)}</KeyedSelect></Field>
        <Field label="Technology type" hint="As NIAP groups its protection profiles"><input name="technology" list="niap-tech" defaultValue={p?.technology} maxLength={200} autoComplete="off" /></Field>
      </div>
      <datalist id="niap-tech">{TECH_SUGGESTIONS.map((t) => <option key={t} value={t} />)}</datalist>
      <div className="grid g4" style={{ gap: 10 }}>
        <Field label="NIAP status"><KeyedSelect name="niap" defaultValue={p?.niap ?? ""}><option value="">Not recorded</option>{NIAP_STATUSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
        <Field label="Product Compliant List entry" hint="The NIAP validation ID"><input name="pcl_id" defaultValue={p?.pcl_id} maxLength={100} /></Field>
        <Field label="Protection profile" hint="Evaluated against"><input name="pp" defaultValue={p?.pp} maxLength={300} /></Field>
        <Field label="Assurance maintenance date"><input type="date" name="maintenance_date" defaultValue={p?.maintenance_date ?? ""} /></Field>
      </div>
      <div className="grid g2" style={{ gap: 10 }}>
        <Field label="Waiver or risk acceptance" hint="For a product not evaluated: the reference, and who approved it"><input name="waiver" defaultValue={p?.waiver} maxLength={1000} /></Field>
        <Field label="Waiver expires"><input type="date" name="waiver_expires" defaultValue={p?.waiver_expires ?? ""} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} defaultValue={p?.notes} maxLength={4000} /></Field>
      <div className="actions"><button className="pri">{p ? "Save" : "Record"}</button>{p && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function IaProducts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/inventory/niap`;
  const x = iaPicture(sys.id);
  const editing = edit && sp.edit ? x.list.find((p) => p.component_id === Number(sp.edit)) : undefined;
  const listed = new Set(x.list.map((p) => p.component_id));
  const comps = all<{ id: number; name: string; kind: string; component_type: string; vendor: string; model: string }>("SELECT id, name, kind, component_type, vendor, model FROM components WHERE system_id = ? AND kind IN ('Hardware', 'Software') ORDER BY kind, name", sys.id).filter((c) => !listed.has(c.id));
  const s = x.summary;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/inventory`}>Inventory</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>IA products and NIAP evaluation (SA-4(7))</h2>
        <p className="small mut" style={{ margin: "4px 0 0" }}>
          List the commercial IA products on this system, such as firewalls, VPN gateways and intrusion prevention, and the IA-enabled products whose security functions it relies on, with their NIAP evaluation.
          SA-4(7) limits them to products evaluated against a NIAP-approved protection profile where one exists for the technology; where none exists, a product that relies on cryptography must use FIPS-validated or NSA-approved cryptography.
        </p>
        <p className="small" style={{ margin: "6px 0 0" }}>
          {x.required ? <><b>Required for this system</b>: {[x.nss && "it is a national security system (CNSSP 11)", x.dod && "it is a DoD system (DoDI 8500.01)"].filter(Boolean).join(", and ")}.</> : <>Recommended for this system; required for national security systems (CNSSP 11) and DoD systems (DoDI 8500.01). The registration profile says which this is.</>}
        </p>
      </div>
      <div className="grid g4">
        <Kpi l="IA products listed" v={s.total} h={`${(() => { const l = comps.filter(looksLikeIa); return l.length ? `Also look like IA products: ${l.slice(0, 3).map((c) => c.name).join(", ")}${l.length > 3 ? ` and ${l.length - 3} more` : ""} · ` : ""; })()}${comps.length} more inventory component(s) not listed`} />
        <Kpi l="NIAP-evaluated" v={s.evaluated} h={`${s.ok} meet SA-4(7)`} />
        <Kpi l="Needing attention" v={<span style={{ color: s.attention ? (x.required ? "var(--bad)" : "var(--warn)") : undefined }}>{s.attention}</span>} h={`${s.notEvaluated} not evaluated without a waiver`} />
        <Kpi l="SA-4(7) suggestion" v={x.result ? <Chip v={x.result.result} /> : "—"} h={x.result ? "From the list below" : "Nothing listed yet"} />
      </div>

      {edit && !editing && comps.some(looksLikeIa) && <p className="small">Inventory items that look like IA products but aren&apos;t listed: {comps.filter(looksLikeIa).slice(0, 12).map((c, i) => <span key={c.id}>{i > 0 && ", "}<Link href={`${back}?add=${c.id}#ia-form`} aria-label={`Record ${c.name} as an IA product`}>{c.name}</Link></span>)}.</p>}
      {edit && (editing ? <IaForm key={editing.component_id} sysId={sys.id} back={back} p={editing} comps={comps} /> : comps.length > 0 && <IaForm key={`new-${sp.add ?? ""}`} sysId={sys.id} back={back} comps={comps} pick={Number(sp.add) || undefined} />)}

      {edit && !editing && (
        <form action={iaProductAction} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="import" />
          <h2>Import a list</h2>
          <p className="small mut" style={{ marginTop: 0 }}>CSV or Excel (.xlsx), such as this list&apos;s own export. Each row names an inventory <b>Component</b>; <b>Role</b>, <b>Technology</b>, <b>NIAP Status</b>, <b>PCL Entry</b>, <b>Protection Profile</b>, <b>Assurance Maintenance Date</b>, <b>Waiver</b> and <b>Notes</b> are read when present. Products already listed are updated from the file.</p>
          <input type="file" name="file" aria-label="IA product list (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
          <button>Import</button>
        </form>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}><h2 style={{ margin: 0, flex: 1 }}>Products <span className="small mut" style={{ fontWeight: 400 }}>{x.list.length}</span></h2>{x.list.length > 0 && <a className="btn sm" href={`/api/systems/${sys.id}/export/ia-products.csv`}>Export (CSV)</a>}</div>
        {x.list.length ? (
          <div className="tw"><table>
            <thead><tr><th scope="col">Component</th><th scope="col">Role and technology</th><th scope="col">NIAP</th><th scope="col">Where it stands</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{x.list.map((p) => {
              const k = x.check.get(p.component_id)!;
              return (
                <tr key={p.component_id}>
                  <td><b>{p.name}</b><div className="small mut">{[p.vendor, p.model || p.version, p.kind].filter(Boolean).join(" · ")}</div></td>
                  <td className="small">{p.role}{p.technology && <div className="mut">{p.technology}</div>}</td>
                  <td className="small">{p.niap || <span className="mut">Not recorded</span>}{p.pcl_id && <div className="mono">PCL {p.pcl_id}</div>}{p.pp && <div className="mut">{p.pp}</div>}{p.maintenance_date && <div className="mut">maintained to {p.maintenance_date}</div>}{p.waiver && <div className="mut">Waiver: {p.waiver}{p.waiver_expires && `, until ${p.waiver_expires}`}</div>}</td>
                  <td className="small" style={{ maxWidth: 340 }}><Chip v={k.state} tone={TONE[k.state]} />{k.problems.map((t, i) => <div key={i} style={{ color: k.ok ? undefined : x.required ? "var(--bad)" : "var(--warn)" }}>{t}</div>)}</td>
                  <td className="nowrap">{edit && <>
                    <Link className="btn sm" href={`${back}?edit=${p.component_id}#ia-form`} aria-label={`Edit ${p.name}`}>Edit</Link>{" "}
                    <form action={iaProductAction} className="inline"><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="remove" /><Hidden name="component_id" value={p.component_id} /><button className="sm danger" aria-label={`Remove ${p.name} from the list`}>Remove</button></form>
                  </>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <div className="empty">No IA or IA-enabled products listed yet.{edit && comps.length ? " Record them above from the inventory." : ""}</div>}
      </div>
    </>
  );
}
