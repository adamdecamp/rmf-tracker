import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { search, parseQuery, highlight, searchGroups, PER_GROUP, MIN_LEN } from "@/lib/search";
import { Chip, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Search" };

const Mark = ({ text, terms }: { text: string; terms: string[] }) => <>{highlight(text, terms).map((p, i) => p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>)}</>;

export default async function Search({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 200);
  const GROUPS_ON = searchGroups();
  const only = GROUPS_ON.some((g) => g.key === sp.in) ? sp.in : undefined;
  const terms = parseQuery(q);
  const groups = terms ? search(u, terms, only) : [];
  const total = groups.reduce((a, g) => a + g.hits.length, 0);
  return (
    <>
      <div className="head"><div><h1>Search</h1><div className="sub">Across the systems you can see: controls, POA&amp;M items, risks, artifacts, evidence requests, incidents, changes, interconnections, inventory, scan and STIG findings, comments, and organization policies</div></div></div>
      <form method="get" className="card actions" role="search" aria-label="Search everything">
        <label className="sr-only" htmlFor="q-main">Search for</label>
        <input id="q-main" name="q" defaultValue={q} placeholder='For example: log4j, 10.0.0.5, CVE-2021-44228, "privileged accounts"' style={{ flex: 1 }} autoFocus />
        <KeyedSelect name="in" defaultValue={only ?? ""} aria-label="Search in"><option value="">Everything</option>{GROUPS_ON.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</KeyedSelect>
        <button className="pri">Search</button>
      </form>
      {q && !terms && <p className="small mut">Type at least {MIN_LEN} characters.</p>}
      {terms && (
        <p className="small" role="status">
          {total ? <>{total}{groups.some((g) => g.more) ? "+" : ""} result(s) for {terms.map((t) => `“${t}”`).join(" and ")}{only ? ` in ${GROUPS_ON.find((g) => g.key === only)!.label}` : ""}.</> : <>No results for {terms.map((t) => `“${t}”`).join(" and ")}. Every word has to appear; try fewer words.</>}
        </p>
      )}
      {groups.map((g) => (
        <section key={g.key} className="card tight" aria-labelledby={`h-${g.key}`}>
          <h2 id={`h-${g.key}`} style={{ padding: "10px 12px 0" }}>{g.label} <span className="mut small">({g.hits.length}{g.more ? "+" : ""})</span></h2>
          <ul style={{ listStyle: "none", margin: 0, padding: "4px 12px 10px" }}>
            {g.hits.map((h, i) => (
              <li key={i} style={{ padding: "6px 0", borderBottom: "1px solid var(--line2)" }}>
                <div><Link href={h.href}><b><Mark text={h.title} terms={terms!} /></b></Link>{h.meta && <> <Chip v={h.meta} /></>}{h.system && <span className="small mut"> · {h.system}</span>}</div>
                {h.text && <div className="small mut"><Mark text={h.text} terms={terms!} /></div>}
              </li>
            ))}
          </ul>
          {g.more && !only && <p className="small" style={{ padding: "0 12px 10px" }}>Showing the first {PER_GROUP}. <Link href={`/search?q=${encodeURIComponent(q)}&in=${g.key}`}>Show more {g.label.toLowerCase()}</Link></p>}
          {g.key === "packages" && terms!.length === 1 && <p className="small" style={{ padding: "0 12px 10px" }}><Link href={`/packages?q=${encodeURIComponent(terms![0])}&contains=1`}>Check versions across all systems</Link>, including software inventories and an affected-version range.</p>}
        </section>
      ))}
    </>
  );
}
