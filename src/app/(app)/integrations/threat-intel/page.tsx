import { requireUser } from "@/lib/auth";
import { tiObjects, tiCounts, READ_TYPES } from "@/lib/ti";
import { threatIntelAction } from "@/app/actions";
import { IntegNav } from "@/components/IntegNav";
import { Back, Chip, Flash, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Threat intelligence" };

export default async function ThreatIntel({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const type = (READ_TYPES as readonly string[]).includes(sp.type) ? sp.type : "";
  const rows = tiObjects(type), counts = tiCounts();
  return (
    <>
      <IntegNav on="/threat-intel" sub="Threat intelligence from STIX 2.1 bundles: context for findings that share a CVE, never a status, severity or risk input" />
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Import STIX 2.1 bundles exported from a threat-intelligence platform or feed. Indicators, vulnerabilities, malware, threat actors, intrusion sets, campaigns, attack patterns, tools and reports are kept with their markings (TLP), dates and source file; other object types are counted and skipped. Indicator patterns are stored as text and never run. A finding whose CVE an object names shows that object as context. Live TAXII collection is not implemented: import exported bundles, which also works offline.</p>
        <p className="small mut" style={{ margin: "6px 0 0" }}>{counts.length ? counts.map((c) => `${c.n} ${c.type}`).join(" · ") : "Nothing imported yet."}</p>
      </div>
      {u.is_admin && (
        <form action={threatIntelAction} className="card row" style={{ gap: 8 }}>
          <Back to="/integrations/threat-intel" />
          <label className="f">STIX 2.1 bundle (.json)<input type="file" name="file" required accept=".json,application/json" /></label>
          <button className="sm auto">Import bundle</button>
        </form>
      )}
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
