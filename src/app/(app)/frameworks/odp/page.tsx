import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { allOdps, orgOdps } from "@/lib/ssp171";
import { odpShort, odpLabel } from "@/lib/ssp171-core";
import { orgOdpAction } from "@/app/actions";
import { Back, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "SP 800-171 Rev 3 parameter values" };
export const dynamic = "force-dynamic";

/** The organization's values for the SP 800-171 Rev 3 organization-defined parameters. */
export default async function OrgOdps({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const admin = !!u.is_admin;
  const odps = allOdps();
  const org = orgOdps();
  const fams = [...new Map(odps.map((o) => [o.family, o.familyTitle])).entries()];
  const fam = fams.some(([f]) => f === sp.family) ? sp.family : fams[0][0];
  const shown = odps.filter((o) => o.family === fam);
  const reqIds = [...new Set(shown.map((o) => o.req))];
  const back = `/frameworks/odp?family=${encodeURIComponent(fam)}`;
  const set = odps.filter((o) => org.get(o.id)?.value).length;
  const latest = [...org.values()].reduce((m, v) => ((v.updated_at ?? "") > m ? v.updated_at ?? "" : m), "");
  return (
    <>
      <Flash sp={sp} />
      <div className="head">
        <div><h1>SP 800-171 Rev 3 parameter values</h1><div className="sub"><Link href="/frameworks?set=r3">NIST SP 800-171 Rev 3</Link> leaves {odps.length} values to the organization. Record the values your policy sets, or the ones DoD or a customer assigns, once here; each system&apos;s Rev 3 plan can then fill its blank parameters from them.</div></div>
      </div>
      <div className="grid g4">
        <Kpi l="Parameters with a value" v={`${set} of ${odps.length}`} h={set < odps.length ? `${odps.length - set} still open` : "Every parameter has a value"} />
      </div>
      <div className="grid" style={{ gridTemplateColumns: "240px 1fr" }}>
        <nav className="card" style={{ padding: 8 }} aria-label="Families">
          {fams.map(([f, t]) => {
            const n = odps.filter((o) => o.family === f), done = n.filter((o) => org.get(o.id)?.value).length;
            return (
              <Link key={f} href={`/frameworks/odp?family=${encodeURIComponent(f)}`} aria-current={f === fam ? "page" : undefined}
                style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: f === fam ? 700 : 400, background: f === fam ? "var(--pri-soft)" : undefined }}>
                <span className="mono">{f}</span> {t} <span className="small mut">({done} of {n.length})</span>
              </Link>
            );
          })}
        </nav>
        <div>
          <form action={orgOdpAction} className="card" key={`${fam}|${org.size}|${latest}`}>
            <Back to={back} /><Hidden name="op" value="save" />
            <h2>{fams.find(([f]) => f === fam)?.[1]}</h2>
            {reqIds.map((rid) => {
              const ps = shown.filter((o) => o.req === rid);
              return (
                <fieldset key={rid} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", margin: "0 0 10px" }}>
                  <legend className="small"><b className="mono">{rid}</b> <b>{ps[0].title}</b></legend>
                  {ps.map((o) => {
                    const v = org.get(o.id);
                    return (
                      <div key={o.id} style={{ marginBottom: 6 }}>
                        {admin && <Hidden name="o" value={o.id} />}
                        {admin
                          ? <label className="f"><span><span className="mono">{odpShort(o.id)}</span> {odpLabel(o.text)}</span><input name={`ov:${o.id}`} maxLength={1000} defaultValue={v?.value ?? ""} /></label>
                          : <p className="small" style={{ margin: 0 }}><span className="mono">{odpShort(o.id)}</span> {odpLabel(o.text)}: {v?.value || <span className="mut">not set</span>}</p>}
                        {v && <div className="small mut">{v.source ? `Source: ${v.source}. ` : ""}Updated {v.updated_at?.slice(0, 16)}{v.updated_by ? ` by ${v.updated_by}` : ""}</div>}
                      </div>
                    );
                  })}
                </fieldset>
              );
            })}
            {admin && (
              <div className="row" style={{ alignItems: "flex-end" }}>
                <label className="f" style={{ flex: 2 }}>Source of the values you change<input name="source" maxLength={300} placeholder="Policy, memorandum or contract that sets them" /></label>
                <button className="pri">Save {fams.find(([f]) => f === fam)?.[1]}</button>
              </div>
            )}
          </form>
          <div className="card">
            <h2>Import and export</h2>
            <p className="small" style={{ marginTop: 0 }}>A CSV or Excel file with a parameter column (<b>ODP</b>, such as 03.01.01.ODP[01] or A.03.01.01.ODP[01]) and a <b>Value</b> column, and optionally a <b>Source</b> column. Blank values leave the current ones as they are.</p>
            <div className="actions">
              <a className="btn" href="/api/frameworks/odp">Export values (CSV)</a>
            </div>
            {admin && (
              <form action={orgOdpAction} style={{ marginTop: 10 }}>
                <Back to={back} /><Hidden name="op" value="import" />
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
