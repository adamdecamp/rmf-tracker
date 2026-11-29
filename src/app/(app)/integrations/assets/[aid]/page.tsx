import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { asset, assetIds, findings, assets } from "@/lib/integ";
import { integAssetAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden } from "@/components/ui";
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
  const users = all<{ id: number; display_name: string }>("SELECT id, display_name FROM users WHERE active = 1 ORDER BY display_name");
  const ports = a.ports ? (JSON.parse(a.ports) as { port: number; protocol: string; service: string | null; product: string | null }[]) : [];
  const others = u.is_admin ? assets(u, {}).filter((x) => x.id !== a.id && x.environment === a.environment) : [];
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
              <tr><th style={{ width: 160 }}>Kind</th><td>{a.kind}</td></tr>
              <tr><th>Host name / FQDN</th><td>{a.hostname ?? "unknown"} / {a.fqdn ?? "unknown"}</td></tr>
              <tr><th>IP / MAC</th><td className="mono">{a.ip ?? "unknown"} / {a.mac ?? "unknown"}</td></tr>
              {a.app_id && <tr><th>Application</th><td className="mono">{a.app_id}</td></tr>}
              <tr><th>OS</th><td>{a.os ?? "unknown"}</td></tr>
              <tr><th>System / environment</th><td>{a.system ?? "No system"} / {a.environment}</td></tr>
              <tr><th>First / last seen</th><td>{a.first_seen.slice(0, 16)} / {ageText(a.last_seen)}</td></tr>
              {a.match_note && <tr><th>Match note</th><td style={{ color: "var(--warn)" }}>{a.match_note}</td></tr>}
            </tbody></table>
          </div>
          <section className="card tight" aria-labelledby="h-ids">
            <h2 id="h-ids" style={{ padding: "10px 12px 0" }}>Identifiers</h2>
            <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>How sources are matched to this asset, strongest first: agent and cloud IDs, then FQDN, MAC, NetBIOS or host name, and IP address last (addresses get reassigned). Matching never crosses environments.</p>
            <table className="small"><thead><tr><th>Kind</th><th>Value</th><th>First seen</th><th>Last seen</th></tr></thead>
              <tbody>{ids.map((i) => <tr key={`${i.kind}${i.value}`}><td>{i.kind}</td><td className="mono">{i.value}</td><td>{i.first_seen.slice(0, 10)}</td><td>{i.last_seen.slice(0, 10)}</td></tr>)}</tbody></table>
          </section>
          {ports.length > 0 && <div className="card"><h2>Open services (discovery scan)</h2><p className="small">{ports.map((p) => `${p.port}/${p.protocol}${p.service ? ` ${p.service}` : ""}${p.product ? ` (${p.product})` : ""}`).join(" · ")}</p></div>}
          <section className="card tight" aria-labelledby="h-f">
            <h2 id="h-f" style={{ padding: "10px 12px 0" }}>Findings ({fs.length})</h2>
            <table className="small"><thead><tr><th>Finding</th><th>Type</th><th>Severity</th><th>Status</th><th>Sources</th></tr></thead>
              <tbody>{fs.map((f) => <tr key={f.id}><td><Link href={`/integrations/findings/${f.id}`}>{f.title}</Link></td><td>{f.type}</td><td>{f.severity ? <Chip v={f.severity} tone={SEV_TONE[f.severity]} /> : "unknown"}</td><td>{f.status}</td><td>{f.sources}</td></tr>)}</tbody></table>
          </section>
        </div>
        <div>
          <form action={integAssetAction} className="card">
            <Back to={back} /><Hidden name="asset_id" value={a.id} /><Hidden name="op" value="save" />
            <h2>Correct</h2>
            <label className="f">System<select name="system_id" defaultValue={a.system_id ?? ""} disabled={!u.is_admin}><option value="">No system</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            {!u.is_admin && <Hidden name="system_id" value={a.system_id ?? ""} />}
            <label className="f">Asset owner<select name="owner_id" defaultValue={a.owner_id ?? ""}><option value="">None</option>{users.map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
            {a.review ? <label className="chk"><input type="checkbox" name="reviewed" /> I checked the match; it is correct</label> : null}
            <button className="pri sm">Save</button>
          </form>
          {u.is_admin && others.length > 0 && (
            <form action={integAssetAction} className="card">
              <Back to={back} /><Hidden name="asset_id" value={a.id} /><Hidden name="op" value="merge" />
              <h2>Merge into another asset</h2>
              <p className="small mut" style={{ marginTop: 0 }}>When two records are the same machine. This record&apos;s identifiers, observations and findings move to the one you choose.</p>
              <label className="f">Same asset as<select name="into" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...others.map((x) => <option key={x.id} value={x.id}>{x.name}{x.ip ? ` (${x.ip})` : ""}</option>)]}</select></label>
              <button className="sm">Merge</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
