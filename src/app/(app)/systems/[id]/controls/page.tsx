import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemControls, effImpl, effAssess } from "@/lib/systems";
import { families } from "@/lib/catalog";
import { IMPL_STATUSES, ASSESS_RESULTS, EDITOR_ROLES } from "@/lib/rmf";
import { toZtId, ztData } from "@/lib/zt";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { systemParamFill, orgParams } from "@/lib/params";
import { fillParamsAction } from "@/app/actions";

export const metadata = { title: "Controls" };

export default async function Controls({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const zt = ztData().ctrls;
  const fams = families(sys.control_rev);
  let rows = systemControls(sys.id);
  const q = (sp.q ?? "").toLowerCase();
  if (sp.family) rows = rows.filter((r) => r.family_id === sp.family);
  if (sp.impl) rows = rows.filter((r) => effImpl(r) === sp.impl);
  if (sp.assess) rows = rows.filter((r) => effAssess(r) === sp.assess);
  if (sp.type) rows = rows.filter((r) => r.control_type === sp.type);
  if (sp.zt === "1") rows = rows.filter((r) => zt[toZtId(r.control_id)]);
  if (sp.out === "1") rows = rows.filter((r) => !r.included);
  if (sp.mine === "1") rows = rows.filter((r) => r.owner_id === u.id);
  if (q) rows = rows.filter((r) => (r.label + " " + r.title + " " + r.impl_statement).toLowerCase().includes(q));
  return (
    <>
      <Flash sp={sp} />
      <form className="card row" method="get">
        <label className="f">Search<input name="q" defaultValue={sp.q} placeholder="ID, title or statement" /></label>
        <label className="f">Family<KeyedSelect name="family" defaultValue={sp.family ?? ""}><option value="">All</option>{fams.map((f) => <option key={f.id} value={f.id}>{f.id.toUpperCase()} {f.title}</option>)}</KeyedSelect></label>
        <label className="f">Implementation<KeyedSelect name="impl" defaultValue={sp.impl ?? ""}><option value="">All</option>{IMPL_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Assessment<KeyedSelect name="assess" defaultValue={sp.assess ?? ""}><option value="">All</option><option>Not Assessed</option>{ASSESS_RESULTS.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Type<KeyedSelect name="type" defaultValue={sp.type ?? ""}><option value="">All</option><option>System-Specific</option><option>Hybrid</option><option>Common</option></KeyedSelect></label>
        <label className="chk auto"><input type="checkbox" name="zt" value="1" defaultChecked={sp.zt === "1"} /> ZT-mapped</label>
        <label className="chk auto"><input type="checkbox" name="out" value="1" defaultChecked={sp.out === "1"} /> Tailored out</label>
        <label className="chk auto"><input type="checkbox" name="mine" value="1" defaultChecked={sp.mine === "1"} /> Owned by me</label>
        <button className="auto" style={{ marginBottom: 10 }}>Filter</button>
      </form>
      {(() => {
        const orgSet = orgParams(sys.control_rev).size;
        if (!orgSet || !can(EDITOR_ROLES)) return null;
        const f = systemParamFill(sys.id, sys.control_rev);
        return (
          <form action={fillParamsAction} className="card row" style={{ alignItems: "center" }}>
            <Back to={`/systems/${sys.id}/controls`} /><Hidden name="system_id" value={sys.id} />
            <p className="small" style={{ margin: 0, flex: 1 }}>The organization has values for {orgSet} parameter(s) (<Link href={`/catalog/parameters?rev=${sys.control_rev}`}>see them</Link>). {f.total ? `${f.total} blank parameter(s) in ${f.controls.length} of this system's selected controls can be filled from them; values already set here stay.` : "Every parameter they cover in this system's selected controls already has a value here."}</p>
            <button className="auto" disabled={!f.total}>Fill {f.total ? `${f.total} ` : ""}blank parameter{f.total === 1 ? "" : "s"}</button>
          </form>
        );
      })()}
      <div className="card tight">
        <h2>{rows.length} controls</h2>
        {rows.length === 0 ? <div className="empty">No controls. <Link href={`/systems/${sys.id}/select`}>Select a baseline</Link> first.</div> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">Control</th><th scope="col">Origin</th><th scope="col">Type</th><th scope="col">Implementation</th><th scope="col">Assessment</th><th scope="col">Last assessed</th><th scope="col">ZT</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.control_id} className={r.included ? undefined : "dim"}>
                <td><Link href={`/systems/${sys.id}/controls/${r.control_id}`}><b className="mono">{r.label}</b> {r.title}</Link>{!r.included && <> <Chip v="Tailored out" /></>}</td>
                <td className="small">{r.origin.replace("overlay:", "")}</td>
                <td className="small">{r.control_type}{r.provider_name && <div className="mut">from {r.provider_name}</div>}</td>
                <td><Chip v={effImpl(r)} /></td>
                <td><Chip v={effAssess(r)} /></td>
                <td className="small nowrap">{r.last_assessed ?? "—"}</td>
                <td className="small">{zt[toZtId(r.control_id)]?.pillars.length ? zt[toZtId(r.control_id)].pillars.length + " pillar(s)" : ""}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
