import Link from "next/link";

const TABS: [string, string][] = [["", "Overview"], ["/findings", "Findings"], ["/assets", "Assets"], ["/identities", "Identities"], ["/evidence", "Analyst entries and evidence"], ["/controls", "Controls"], ["/threat-intel", "Threat intelligence"], ["/catalog", "Catalog and status"]];

/** Section tabs for the integration layer. */
export function IntegNav({ on, sub }: { on: string; sub?: string }) {
  return (
    <>
      <div className="head"><div><h1>Integrations</h1><div className="sub">{sub ?? "Findings from security tools, normalized and correlated across sources, with each source observation kept as evidence"}</div></div></div>
      <nav className="tabs" aria-label="Integration sections" style={{ marginBottom: 14 }}>
        {TABS.map(([p, l]) => <Link key={p} href={`/integrations${p}`} className={on === p ? "on" : undefined} aria-current={on === p ? "page" : undefined}>{l}</Link>)}
      </nav>
    </>
  );
}

export const ageText = (t: string | null) => {
  if (!t) return "never";
  const h = (Date.now() - Date.parse(t.replace(" ", "T") + (t.includes("Z") || t.includes("+") ? "" : "Z"))) / 3600000;
  return h < 1 ? "under an hour ago" : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
export const SEV_TONE: Record<string, string> = { critical: "bad", high: "bad", medium: "warn", low: "info", info: "" };
