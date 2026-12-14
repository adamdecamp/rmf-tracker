import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { asset, assetIds, findings, assets } from "@/lib/integ";
import { integAssetAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";
import { IntegNav, SEV_TONE, ageText } from "@/components/IntegNav";

export const metadata = { title: "Integration asset" };

export default async function AssetPage({ params, searchParams }: { params: Promise<{ aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const a = asset(u, Number((await params).aid));
  if (!a) notFound();
  const ids = assetIds(a.id);
  const fs = findings(u, { asset: a.id, status: undefined, limit: 300 });
  const back = `/integrations/assets/${a.id}`;
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  // Active accounts, plus the current owner if theirs was disabled, so saving the form doesn't drop them unseen.
  const users = all<{ id: number; display_name: string; username: string }>("SELECT id, username, CASE WHEN active = 1 THEN display_name ELSE display_name || ' (account disabled)' END AS display_name FROM users WHERE active = 1 OR id = ? ORDER BY display_name", a.owner_id ?? 0);
  const ports = a.ports ? (JSON.parse(a.ports) as { port: number; protocol: string; service: string | null; product: string | null }[]) : [];
  const others = u.is_admin ? assets(u, {}).filter((x) => x.id !== a.id && x.environment === a.environment) : [];
  const obs = u.is_admin ? all<{ id: number; product: string; type: string; title: string; state: string; finding_id: number; connector: string | null }>(
    "SELECT o.id, o.product, o.type, o.title, o.state, o.finding_id, c.name AS connector FROM integ_obs o LEFT JOIN integ_connectors c ON c.id = o.connector_id WHERE o.asset_id = ? ORDER BY o.product, o.id LIMIT 500", a.id) : [];
  const bySource = [...new Set(obs.map((o) => o.product))].map((p) => ({ p, n: obs.filter((o) => o.product === p).length }));
  return (
    <>
      <IntegNav on="/assets" sub={`Asset: ${a.name}`} />
      <Flash sp={sp} />
      <p className="small"><Link href="/integrations/assets">← Assets</Link></p>
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>{a.name} {a.review ? <Chip v="Check match" tone="warn" /> : null}</h2>
            <table className="small"><tbody>
              <tr><th scope="row" style={{ width: 160 }}>Kind</th><td>{a.kind}</td></tr>
              <tr><th scope="row">Host name / FQDN</th><td>{a.hostname ?? "unknown"} / {a.fqdn ?? "unknown"}</td></tr>
              <tr><th scope="row">IP / MAC</th><td className="mono">{a.ip ?? "unknown"} / {a.mac ?? "unknown"}</td></tr>
              {a.app_id && <tr><th scope="row">Application</th><td className="mono">{a.app_id}</td></tr>}
              <tr><th scope="row">OS</th><td>{a.os ?? "unknown"}</td></tr>
              <tr><th scope="row">System / environment</th><td>{a.system ?? "No system"} / {a.environment}</td></tr>
              <tr><th scope="row">First / last seen</th><td>{a.first_seen.slice(0, 16)} / {ageText(a.last_seen)}</td></tr>
              {a.match_note && <tr><th scope="row">Match note</th><td style={{ color: "var(--warn)" }}>{a.match_note}</td></tr>}
            </tbody></table>
          </div>
          <section className="card tight" aria-labelledby="h-ids">
            <h2 id="h-ids" style={{ padding: "10px 12px 0" }}>Identifiers</h2>
            <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>How sources are matched to this asset, strongest first: agent and cloud IDs, then FQDN, MAC, NetBIOS or host name, and IP address last (addresses get reassigned). Matching never crosses environments.</p>
            <table className="small"><thead><tr>{!!u.is_admin && <th scope="col"><span className="sr-only">Move</span></th>}<th scope="col">Kind</th><th scope="col">Value</th><th scope="col">First seen</th><th scope="col">Last seen</th></tr></thead>
              <tbody>{ids.map((i) => <tr key={`${i.kind}${i.value}`}>{!!u.is_admin && <td><input type="checkbox" form="sep" name="ident" value={`${i.kind}|${encodeURIComponent(i.value)}`} aria-label={`Move identifier ${i.kind} ${i.value} to the other asset`} /></td>}<td>{i.kind}</td><td className="mono">{i.value}</td><td>{i.first_seen.slice(0, 10)}</td><td>{i.last_seen.slice(0, 10)}</td></tr>)}</tbody></table>
          </section>
          {ports.length > 0 && <div className="card"><h2>Open services (discovery scan)</h2><p className="small">{ports.map((p) => `${p.port}/${p.protocol}${p.service ? ` ${p.service}` : ""}${p.product ? ` (${p.product})` : ""}`).join(" · ")}</p></div>}
          <section className="card tight" aria-labelledby="h-f">
            <h2 id="h-f" style={{ padding: "10px 12px 0" }}>Findings ({fs.length})</h2>
            <table className="small"><thead><tr><th scope="col">Finding</th><th scope="col">Type</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">Sources</th></tr></thead>
              <tbody>{fs.map((f) => <tr key={f.id}><td><Link href={`/integrations/findings/${f.id}`}>{f.title}</Link></td><td>{f.type}</td><td>{f.severity ? <Chip v={f.severity} tone={SEV_TONE[f.severity]} /> : "unknown"}</td><td>{f.status}</td><td>{f.sources}</td></tr>)}</tbody></table>
          </section>
        </div>
        <div>
          <form action={integAssetAction} className="card">
            <Back to={back} /><Hidden name="asset_id" value={a.id} /><Hidden name="op" value="save" />
            <h2>Correct</h2>
            <label className="f">System<KeyedSelect name="system_id" defaultValue={a.system_id ?? ""} disabled={!u.is_admin}><option value="">No system</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
            {!u.is_admin && <Hidden name="system_id" value={a.system_id ?? ""} />}
            <PeopleList id="owners" people={users} /><label className="f">Asset owner<PersonPicker name="owner_id" people={users} list="owners" value={a.owner_id} empty="None" /></label>
            {a.review ? <label className="chk"><input type="checkbox" name="reviewed" /> I checked the match; it is correct</label> : null}
            <button className="pri sm">Save</button>
          </form>
          {!!u.is_admin && obs.length + ids.length > 0 && (
            <form action={integAssetAction} className="card" id="sep">
              <Back to={back} /><Hidden name="asset_id" value={a.id} /><Hidden name="op" value="separate" />
              <h2>Separate wrongly matched records</h2>
              <p className="small mut" style={{ marginTop: 0 }}>
                When records from another machine were matched here, for example by an address that was reassigned. Move them, and tick the identifiers that caused the match in the table on the left,
                so later imports carrying them match the other asset. Findings follow their observations; one whose observations all move keeps its owner, exception and links.
              </p>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="small"><b>Everything from these sources</b></legend>
                {bySource.map((x) => <label key={x.p} className="chk small"><input type="checkbox" name="source" value={x.p} /> {x.p} ({x.n})</label>)}
              </fieldset>
              <details style={{ margin: "8px 0" }}><summary className="small">Or pick observations ({obs.length})</summary>
                <div style={{ maxHeight: 220, overflow: "auto" }} tabIndex={0} role="group" aria-label="Observations on this asset">
                  {obs.map((o) => <label key={o.id} className="chk small"><input type="checkbox" name="obs_id" value={o.id} /> {o.product}: {o.title.slice(0, 70)} <span className="mut">({o.type}, {o.state})</span></label>)}
                </div>
              </details>
              <label className="f">Move to<KeyedSelect name="into" defaultValue=""><option value="">A new asset</option>{others.map((x) => <option key={x.id} value={x.id}>{x.name}{x.ip ? ` (${x.ip})` : ""}</option>)}</KeyedSelect></label>
              <label className="f">New asset name (when moving to a new asset)<input name="new_name" placeholder="e.g. the address or host name" maxLength={200} /></label>
              <button className="sm">Separate</button>
            </form>
          )}
          {!!u.is_admin && others.length > 0 && (
            <form action={integAssetAction} className="card">
              <Back to={back} /><Hidden name="asset_id" value={a.id} /><Hidden name="op" value="merge" />
              <h2>Merge into another asset</h2>
              <p className="small mut" style={{ marginTop: 0 }}>When two records are the same machine. This record&apos;s identifiers, observations and findings move to the one you choose.</p>
              <label className="f">Same asset as<KeyedSelect name="into" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...others.map((x) => <option key={x.id} value={x.id}>{x.name}{x.ip ? ` (${x.ip})` : ""}</option>)]}</KeyedSelect></label>
              <button className="sm">Merge</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
