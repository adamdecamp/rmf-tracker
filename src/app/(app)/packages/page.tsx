import Link from "next/link";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { canManageDirectives } from "@/lib/directives";
import { findPackages, parsePackageQuery, queryText } from "@/lib/packages";
import { all } from "@/lib/db";
import { Chip, Field, Kpi } from "@/components/ui";

export const metadata = { title: "Software packages (all systems)" };
export const dynamic = "force-dynamic";

const IN_RANGE = { yes: <Chip v="Yes" tone="bad" />, no: <Chip v="No" tone="ok" />, unknown: <Chip v="Version unknown" tone="warn" /> };

export default async function Packages({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 500), versions = (sp.versions ?? "").slice(0, 500), contains = sp.contains === "1";
  const r = findPackages(u, q, versions, contains);
  // Open directives whose package search is this same package: respond there rather than starting again.
  const same = r.query ? all<{ id: number; number: string; title: string; pkg_query: string }>("SELECT id, number, title, pkg_query FROM directives WHERE status = 'Open' AND pkg_query <> ''")
    .filter((d) => { const p = parsePackageQuery(d.pkg_query); return !!p && queryText(p).toLowerCase() === r.queryText.toLowerCase(); }) : [];
  const asked = !!q.trim(), ranged = r.range.length > 0, ok = asked && !!r.query && !r.error;
  const affectedItems = r.hits.filter((h) => h.affected).length;
  const uncovered = r.gaps.reduce((a, g) => a + g.uncovered, 0);
  const qs = new URLSearchParams({ q, versions, ...(contains ? { contains: "1" } : {}) }).toString();
  const some = visibleSystemIds(u) !== "all";
  return (
    <>
      <div className="head">
        <div><h1>Software packages</h1><div className="sub">Which systems include a package, from their SBOMs and software inventories, and whether each version is in an affected range: for a vulnerability advisory, a tasking order or a data call (SR-4, SI-2, SI-5).</div></div>
        {ok && <div className="actions"><a className="btn sm" href={`/api/packages/csv?${qs}`}>Export (CSV)</a>{canManageDirectives(u) && <Link className="btn sm" href={`/directives?${new URLSearchParams({ new: "1", pkg: q, versions })}`}>Record a directive for this package</Link>}</div>}
      </div>

      {/* Keyed by the search so following a link to another search remounts the inputs with its values. */}
      <form key={qs} className="card" method="get" role="search" aria-label="Find a package">
        <div className="grid g2" style={{ gap: 10 }}>
          <Field label="Package" hint="A name (log4j-core), a package URL (pkg:maven/org.apache.logging.log4j/log4j-core) or a CPE (cpe:2.3:a:apache:log4j)">
            <input name="q" defaultValue={q} required maxLength={500} autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="Affected versions (optional)" hint="As the advisory gives them: <2.17.1, >=2.0-beta9 <2.15.0, 2.0 to 2.14.1, before 2.17.1 or 2.14.x. Separate alternatives with || or a comma.">
            <input name="versions" defaultValue={versions} maxLength={500} autoComplete="off" spellCheck={false} />
          </Field>
        </div>
        <label className="chk"><input type="checkbox" name="contains" value="1" defaultChecked={contains} /> Also match package names that contain it</label>
        <div className="actions" style={{ marginTop: 8 }}><button className="pri">Find</button></div>
      </form>

      {asked && !r.query && <div className="flash err" role="alert">That isn&apos;t a package URL or CPE that can be read. A package URL looks like pkg:maven/org.apache.logging.log4j/log4j-core; a CPE needs at least its part, vendor and product, like cpe:2.3:a:apache:log4j.</div>}
      {asked && r.error && <div className="flash err" role="alert">Affected versions: {r.error} Write them like &lt;2.17.1 or &gt;=2.0-beta9 &lt;2.15.0.</div>}

      {ok && same.length > 0 && <p className="small">Open directive{same.length === 1 ? "" : "s"} about this package: {same.map((d, i) => <span key={d.id}>{i > 0 && ", "}<Link href={`/directives/${d.id}`}>{d.number}</Link> {d.title}</span>)}.</p>}
      {ok && <>
        <div className="grid g4">
          <Kpi l="Systems with it" v={r.systems} h={`${r.hits.length} item(s) in ${r.searched} active system(s) searched`} />
          <Kpi l="Systems in the affected range" v={ranged ? <span style={{ color: r.affectedSystems ? "var(--bad)" : undefined }}>{r.affectedSystems}</span> : "—"} h={ranged ? `${affectedItems} item(s) in range` : "Give affected versions to check them"} />
          <Kpi l="Version unknown" v={ranged ? <span style={{ color: r.unknownVersions ? "var(--warn)" : undefined }}>{r.unknownVersions}</span> : "—"} h="Blank or not a version: check these by hand" />
          <Kpi l="Software without an SBOM" v={<span style={{ color: uncovered ? "var(--warn)" : undefined }}>{uncovered}</span>} h={`in ${r.gaps.length} system(s): only their inventory names are searched`} />
        </div>
        <div className="card tight">
          <div style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0 }}>{r.queryText}{ranged && <span className="small mut" style={{ fontWeight: 400 }}> · affected versions read as {r.rangeText}{!versions.trim() && " (from the package URL or CPE)"}</span>}</h2>
            <p className="small mut" style={{ margin: "4px 0 8px" }}>{r.query?.kind === "purl" ? "Matched on the package URL's type, namespace and name. SBOM packages without a package URL aren't matched; search by name to include them." : r.query?.kind === "cpe" ? "SBOM packages matched on their CPE; inventory items on the CPE's vendor and product." : contains ? "SBOM packages whose name or package URL contains it; inventory items whose vendor and name contain it." : "SBOM packages with this exact name (or this name after a Maven group, or in their package URL); inventory items whose vendor and name contain it."} Decommissioned systems are left out{some ? ", and only systems you have a role on are searched" : ""}.{r.staleSbomHits > 0 && <span style={{ color: "var(--warn)" }}> {r.staleSbomHits} result(s) come from SBOMs more than 180 days old, which may not reflect what is installed now.</span>}</p>
          </div>
          {r.hits.length > 0 ? (
            <div className="tw"><table>
              <thead><tr><th scope="col">System</th><th scope="col">Where</th><th scope="col">Package</th><th scope="col">Version</th><th scope="col">Supplier or vendor</th><th scope="col">Identifier</th><th scope="col">In affected range</th></tr></thead>
              <tbody>{r.hits.map((h, i) => (
                <tr key={i}>
                  <td className="small"><Link href={`/systems/${h.system_id}`}>{h.system}</Link></td>
                  <td className="small"><Link href={h.href}>{h.where}</Link><div className="mut">{h.source}</div></td>
                  <td>{h.name}</td>
                  <td className="small mono">{h.version || <span className="mut">none</span>}</td>
                  <td className="small">{h.supplier}</td>
                  <td className="small mono" style={{ overflowWrap: "anywhere", maxWidth: 320 }}>{h.identifier}</td>
                  <td className="nowrap">{!ranged ? <span className="mut">—</span> : h.affected === null ? IN_RANGE.unknown : h.affected ? IN_RANGE.yes : IN_RANGE.no}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <div className="empty">No SBOM package or software inventory item in the systems searched matches.{uncovered > 0 && " That isn't proof it's absent: see the software without an SBOM below."}</div>}
        </div>
      </>}

      {r.gaps.length > 0 && (
        <div className="card">
          <h2>What this can&apos;t see inside</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Software components with no SBOM are searched by their inventory name and version only, not the packages inside them. Ask the supplier for an SBOM (EO 14028; OMB M-22-18) and import it on the system&apos;s Supply chain tab.</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {r.gaps.map((g) => <li key={g.system_id}><Link href={`/systems/${g.system_id}/supply-chain`}>{g.system}</Link>: {g.uncovered} software component(s) without an SBOM{g.sboms ? `, ${g.sboms} SBOM(s) on file` : ", no SBOMs on file"}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}
