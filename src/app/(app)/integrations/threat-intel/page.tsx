import { isOneOf } from "@/lib/guards-core";
import { requireUser } from "@/lib/auth";
import { tiObjects, tiCounts, tiFeeds, READ_TYPES, TAXII_AUTHS } from "@/lib/ti";
import { networkMode } from "@/lib/network";
import { threatIntelAction } from "@/app/actions";
import { IntegNav } from "@/components/IntegNav";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Threat intelligence" };

export default async function ThreatIntel({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const type = isOneOf(READ_TYPES, sp.type) ? sp.type : "";
  const rows = tiObjects(type), counts = tiCounts(), feeds = tiFeeds(), mode = networkMode();
  const back = "/integrations/threat-intel";
  const F = ({ id, op, label, pri, danger }: { id: number; op: string; label: string; pri?: boolean; danger?: boolean }) => <form action={threatIntelAction}><Back to={back} /><Hidden name="op" value={op} /><Hidden name="feed_id" value={id} /><button className={`sm${pri ? " pri" : ""}${danger ? " danger" : ""}`}>{label}</button></form>;
  return (
    <>
      <IntegNav on="/threat-intel" sub="Threat intelligence from STIX 2.1 bundles: context for findings that share a CVE, never a status, severity or risk input" />
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Import STIX 2.1 bundles exported from a threat-intelligence platform or feed. Indicators, vulnerabilities, malware, threat actors, intrusion sets, campaigns, attack patterns, tools and reports are kept with their markings (TLP), dates and source file; other object types are counted and skipped. Indicator patterns are stored as text and never run. A finding whose CVE an object names shows that object as context. Import exported bundles (works offline), or pull from a TAXII 2.1 collection below (connected mode).</p>
        <p className="small mut" style={{ margin: "6px 0 0" }}>{counts.length ? counts.map((c) => `${c.n} ${c.type}`).join(" · ") : "Nothing imported yet."}</p>
      </div>
      {!!u.is_admin && (
        <form action={threatIntelAction} className="card row" style={{ gap: 8 }}>
          <Back to="/integrations/threat-intel" />
          <label className="f">STIX 2.1 bundle (.json)<input type="file" name="file" required accept=".json,application/json" /></label>
          <button className="sm auto">Import bundle</button>
        </form>
      )}
      <div className="card">
        <h2>TAXII 2.1 feeds</h2>
        <p className="small mut" style={{ marginTop: 0 }}>Read-only: the app lists collections and gets objects, nothing else. Feeds use the outbound rules for API connectors: connected mode, HTTPS, a host on the allow list (Settings &amp; data), no redirects. Secrets are environment variables named RMF_INTEG_…, never stored here. Each pull continues from where the last one stopped (the server&apos;s date-added marker).{mode !== "connected" && <b> Air-gapped mode is on, so feeds can&apos;t be pulled.</b>}</p>
        {feeds.length === 0 ? <p className="small mut">No feeds.</p> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">Feed</th><th scope="col">Collection</th><th scope="col">Last pull</th><th scope="col">Objects</th>{!!u.is_admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{feeds.map((f) => (
              <tr key={f.id} className={f.enabled ? undefined : "dim"}>
                <td><b>{f.name}</b>{!f.enabled && <> <Chip v="Disabled" /></>}<div className="small mut mono" style={{ wordBreak: "break-all" }}>{f.api_root}</div><div className="small mut">{f.auth === "none" ? "No authentication" : `${f.auth} · ${f.secret_env}`}{f.schedule_hours ? ` · every ${f.schedule_hours} h` : " · manual"}</div></td>
                <td className="small mono">{f.collection_id}<div className="mut">{f.added_after ? `added after ${f.added_after}` : "from the start"}</div></td>
                <td className="small">{f.last_attempt_at ? f.last_attempt_at.slice(0, 16) : "Never"}{f.last_result && <div className={f.last_error ? "" : "mut"} style={f.last_error ? { color: "var(--bad)" } : undefined}>{f.last_result}</div>}</td>
                <td className="num">{f.objects}</td>
                {!!u.is_admin && <td><div className="actions"><F id={f.id} op="feed-check" label="Check" /><F id={f.id} op="feed-pull" label="Pull now" pri /><F id={f.id} op={f.enabled ? "feed-disable" : "feed-enable"} label={f.enabled ? "Disable" : "Enable"} /><F id={f.id} op="feed-reset" label="Start over" /><F id={f.id} op="feed-delete" label="Delete" danger /></div></td>}
              </tr>))}</tbody>
          </table></div>
        )}
        {!!u.is_admin && (
          <form action={threatIntelAction} style={{ marginTop: 10 }}>
            <Back to={back} /><Hidden name="op" value="feed-add" />
            <h3>Add a feed</h3>
            <div className="grid g3" style={{ gap: 10 }}>
              <label className="f">Name<input name="name" required maxLength={100} /></label>
              <label className="f">API root<input name="api_root" required maxLength={500} placeholder="https://taxii.example.org/api1/" /></label>
              <label className="f">Collection ID<input name="collection_id" required maxLength={36} placeholder="UUID from the server's collection list" /></label>
              <label className="f">Authentication<KeyedSelect name="auth" defaultValue="none">{TAXII_AUTHS.map((a) => <option key={a} value={a}>{a === "none" ? "None" : a === "basic" ? "Basic (user name and password)" : "Bearer token"}</option>)}</KeyedSelect></label>
              <label className="f">User name (basic only)<input name="username" maxLength={200} autoComplete="off" /></label>
              <label className="f">Password or token: environment variable name<input name="secret_env" maxLength={70} placeholder="RMF_INTEG_TAXII_TOKEN" autoComplete="off" /></label>
              <label className="f">Pull every (hours)<input type="number" name="schedule_hours" min={1} max={168} placeholder="Manual only" /></label>
            </div>
            <button className="sm pri">Add feed</button>
          </form>
        )}
      </div>
      <form method="get" className="row small" style={{ gap: 8 }}>
        <label className="f">Type<KeyedSelect name="type" defaultValue={type}><option value="">All</option>{READ_TYPES.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></label>
        <button className="sm auto">Show</button>
      </form>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Object</th><th scope="col">CVEs and ATT&amp;CK</th><th scope="col">Marking</th><th scope="col">Modified</th><th scope="col">Source</th></tr></thead>
        <tbody>{rows.length === 0 ? <tr><td colSpan={5} className="small mut">No threat intelligence imported.</td></tr> : rows.map((t) => (
          <tr key={t.id}>
            <td>{t.name || <span className="mut">(no name)</span>}<div className="small mut">{t.type}{t.confidence !== null ? ` · confidence ${t.confidence}` : ""}{(JSON.parse(t.labels) as string[]).length ? ` · ${(JSON.parse(t.labels) as string[]).join(", ")}` : ""}</div>
              {t.pattern && <div className="small mono" style={{ wordBreak: "break-all" }} title="Stored as text; never evaluated">{t.pattern_type}: {t.pattern.slice(0, 200)}</div>}</td>
            <td className="small mono">{[...(JSON.parse(t.cves) as string[]), ...(JSON.parse(t.attack_ids) as string[])].join(" ") || "—"}</td>
            <td>{t.marking ? <Chip v={t.marking} tone={/RED/.test(t.marking) ? "bad" : /AMBER/.test(t.marking) ? "warn" : ""} /> : <span className="small mut">None given</span>}</td>
            <td className="small nowrap">{t.modified?.slice(0, 10) ?? "—"}{t.valid_until && <div className="mut">valid until {t.valid_until.slice(0, 10)}</div>}</td>
            <td className="small">{t.source_file}<div className="mut">{t.imported_at.slice(0, 10)}</div></td>
          </tr>))}</tbody>
      </table></div></div>
    </>
  );
}
