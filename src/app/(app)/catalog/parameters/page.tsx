import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { families } from "@/lib/catalog";
import { catalogParams, orgParams } from "@/lib/params";
import { REVS, type Rev } from "@/lib/rev";
import { orgParamAction } from "@/app/actions";
import { Back, Flash, Hidden, Kpi } from "@/components/ui";
import { moduleOn } from "@/lib/modules";
import { dhsData } from "@/lib/dhs-baselines";
import { DHS_LEVELS, type DhsLevel } from "@/lib/dhs-baselines-core";

export const metadata = { title: "SP 800-53 parameter values" };
export const dynamic = "force-dynamic";

/** The organization's values for SP 800-53 organization-defined parameters, family by family. */
export default async function OrgParams({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const admin = !!u.is_admin;
  const rev: Rev = sp.rev === "rev4" ? "rev4" : "rev5";
  const ctrls = catalogParams(rev);
  const org = orgParams(rev);
  const fams = families(rev).filter((f) => ctrls.some((c) => c.family_id === f.id));
  const fam = fams.some((f) => f.id === sp.family) ? sp.family! : fams[0]?.id ?? "ac";
  const shown = ctrls.filter((c) => c.family_id === fam);
  const total = ctrls.reduce((n, c) => n + c.params.length, 0);
  const set = ctrls.reduce((n, c) => n + c.params.filter((p) => org.get(p.id)?.value).length, 0);
  // With the DHS 4300A module on, DHS's values for a chosen level (Attachment CC) show beside each Rev. 5 control's fields,
  // for an organization recording its Component's values.
  const dhsOn = rev === "rev5" && moduleOn("dhs");
  const dhsLevel: DhsLevel | null = dhsOn && (DHS_LEVELS as string[]).includes(sp.dhs ?? "") ? (sp.dhs as DhsLevel) : null;
  const dhs = dhsLevel ? dhsData() : null;
  const dq = dhsLevel ? `&dhs=${dhsLevel}` : "";
  const back = `/catalog/parameters?rev=${rev}&family=${fam}${dq}`;
  const latest = [...org.values()].reduce((m, v) => ((v.updated_at ?? "") > m ? v.updated_at ?? "" : m), "");
  return (
    <>
      <Flash sp={sp} />
      <div className="head">
        <div><h1>SP 800-53 parameter values</h1><div className="sub">Record once the values your policy sets for the controls&apos; organization-defined parameters, or the ones DoD, CNSSI 1253 or a customer assigns. Each system&apos;s controls can then fill their blank parameters from them. <Link href={`/catalog?rev=${rev}`}>Catalog</Link></div></div>
        <div className="actions">{REVS.map((r) => <Link key={r.id} className={`btn sm ${rev === r.id ? "pri" : ""}`} href={`/catalog/parameters?rev=${r.id}`}>{r.name}</Link>)}</div>
      </div>
      <div className="grid g4">
        <Kpi l="Parameters with a value" v={`${set} of ${total}`} h={`${ctrls.length} controls and enhancements have parameters`} />
      </div>
      {dhsOn && (
        <div className="card row" style={{ alignItems: "center", gap: 8 }}>
          <span className="small"><b>DHS 4300A values beside each control:</b></span>
          <Link className={`btn sm ${!dhsLevel ? "pri" : ""}`} href={`/catalog/parameters?rev=${rev}&family=${fam}`}>None</Link>
          {DHS_LEVELS.map((l) => <Link key={l} className={`btn sm ${dhsLevel === l ? "pri" : ""}`} href={`/catalog/parameters?rev=${rev}&family=${fam}&dhs=${l}`}>{l[0].toUpperCase() + l.slice(1)}</Link>)}
          {dhsLevel && <span className="small mut">From Attachment CC, as DHS words them by control part; enter your Component&apos;s values in the fields, with the source below.</span>}
        </div>
      )}
      <div className="grid" style={{ gridTemplateColumns: "220px 1fr" }}>
        <nav className="card" style={{ padding: 8 }} aria-label="Families">
          {fams.map((f) => {
            const cs = ctrls.filter((c) => c.family_id === f.id), n = cs.reduce((a, c) => a + c.params.length, 0), d = cs.reduce((a, c) => a + c.params.filter((p) => org.get(p.id)?.value).length, 0);
            return (
              <Link key={f.id} href={`/catalog/parameters?rev=${rev}&family=${f.id}${dq}`} aria-current={f.id === fam ? "page" : undefined}
                style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: f.id === fam ? 700 : 400, background: f.id === fam ? "var(--pri-soft)" : undefined }}>
                <span className="mono">{f.id.toUpperCase()}</span> {f.title} <span className="small mut">({d} of {n})</span>
              </Link>
            );
          })}
        </nav>
        <div>
          <form action={orgParamAction} className="card" key={`${rev}|${fam}|${org.size}|${latest}`}>
            <Back to={back} /><Hidden name="op" value="save" /><Hidden name="rev" value={rev} />
            <h2>{fams.find((f) => f.id === fam)?.title}</h2>
            {shown.map((c) => (
              <fieldset key={c.id} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", margin: "0 0 10px" }}>
                <legend className="small"><b className="mono">{c.label}</b> <b>{c.title}</b></legend>
                {dhs && dhsLevel && (() => {
                  const x = dhs.details[dhsLevel][c.id];
                  const inB = dhs.baselines[dhsLevel].includes(c.id);
                  const vals = [x?.tier1 && [dhs.columns.tier1, x.tier1], x?.values && [dhs.columns.values, x.values]].filter(Boolean) as [string, string][];
                  return (
                    <div className="small" style={{ margin: "0 0 6px", padding: "6px 8px", background: "var(--pri-soft)", borderRadius: 6 }}>
                      {!inB ? <span className="mut">Not in the DHS {dhsLevel} baseline.</span>
                        : !vals.length ? <span className="mut">DHS sets no value for this control at {dhsLevel}.</span>
                        : vals.map(([h, v]) => <div key={h}><b>DHS {dhsLevel}, {h}:</b><div className="mono" style={{ whiteSpace: "pre-wrap" }}>{v}</div></div>)}
                    </div>
                  );
                })()}
                {c.params.map((p) => {
                  const v = org.get(p.id);
                  const what = p.guideline ? p.guideline.replace(/\s+(?:is|are) (?:defined|selected);?$/, "") : p.label;
                  return (
                    <div key={p.id} style={{ marginBottom: 6 }}>
                      {admin && <Hidden name="p" value={p.id} />}
                      {admin
                        ? <label className="f"><span><span className="mono">{p.id}</span> {what}{p.choices ? ` (choose: ${p.choices.join("; ")})` : ""}</span><input name={`pv:${p.id}`} maxLength={1000} defaultValue={v?.value ?? ""} /></label>
                        : <p className="small" style={{ margin: 0 }}><span className="mono">{p.id}</span> {what}: {v?.value || <span className="mut">not set</span>}</p>}
                      {v && <div className="small mut">{v.source ? `Source: ${v.source}. ` : ""}Updated {v.updated_at?.slice(0, 16)}{v.updated_by ? ` by ${v.updated_by}` : ""}</div>}
                    </div>
                  );
                })}
              </fieldset>
            ))}
            {admin && (
              <div className="row" style={{ alignItems: "flex-end" }}>
                <label className="f" style={{ flex: 2 }}>Source of the values you change<input name="source" maxLength={300} placeholder="Policy, CNSSI 1253, or the memorandum that sets them" /></label>
                <button className="pri">Save {fams.find((f) => f.id === fam)?.title}</button>
              </div>
            )}
          </form>
          <div className="card">
            <h2>Import and export</h2>
            <p className="small" style={{ marginTop: 0 }}>A CSV or Excel file with a <b>Parameter</b> column (the catalog&apos;s parameter id, such as {rev === "rev5" ? "ac-02_odp.01" : "ac-2_prm_1"}) and a <b>Value</b> column, and optionally a <b>Source</b> column. The export lists every parameter in that shape. Blank values leave the current ones as they are.</p>
            <a className="btn" href={`/api/catalog/parameters?rev=${rev}`}>Export {REVS.find((r) => r.id === rev)?.name} values (CSV)</a>
            {admin && (
              <form action={orgParamAction} style={{ marginTop: 10 }}>
                <Back to={back} /><Hidden name="op" value="import" /><Hidden name="rev" value={rev} />
                <input type="file" name="file" aria-label="Parameter values spreadsheet (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
                <button>Import</button>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
