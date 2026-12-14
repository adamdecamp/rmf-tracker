import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { capecData } from "@/lib/threat-catalogs";
import { search } from "@/lib/threat-catalogs-core";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "CAPEC attack patterns" };

const SHOWN = 250;
const LEVELS = ["Meta", "Standard", "Detailed"];
const RATINGS = ["Very High", "High", "Medium", "Low", "Very Low"];

export default async function CapecPatterns({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const c = capecData();
  const level = LEVELS.includes(sp.level) ? sp.level : "";
  const severity = RATINGS.includes(sp.severity) ? sp.severity : "";
  let list = search(c.patterns, sp.q ?? "");
  if (level) list = list.filter((p) => p.abstraction === level);
  if (severity) list = list.filter((p) => p.severity === severity);
  if (sp.attack === "1") list = list.filter((p) => p.attack.length);
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>CAPEC attack patterns</h1><div className="sub">MITRE CAPEC {c.version}: how attackers exploit weaknesses, with the CWE weaknesses and ATT&amp;CK techniques each pattern names</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Search<input name="q" defaultValue={sp.q ?? ""} placeholder="sql injection, CAPEC-66, session" /></label>
          <label className="f">Abstraction<KeyedSelect name="level" defaultValue={level}><option value="">All</option>{LEVELS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
          <label className="f">Typical severity<KeyedSelect name="severity" defaultValue={severity}><option value="">Any</option>{RATINGS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="attack" value="1" defaultChecked={sp.attack === "1"} /> Only patterns that name an ATT&amp;CK technique</label>
        <button>Show</button>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Pattern</th><th scope="col">Abstraction</th><th scope="col">Likelihood</th><th scope="col">Severity</th><th scope="col" className="num">CWEs</th><th scope="col">ATT&amp;CK</th></tr></thead>
          <tbody>{list.slice(0, SHOWN).map((p) => (
            <tr key={p.id}>
              <td><Link href={`/threats/capec/${p.id}`}><span className="mono small">{p.id}</span> <b>{p.name}</b></Link></td>
              <td className="small">{p.abstraction}</td><td className="small">{p.likelihood}</td><td className="small">{p.severity}</td>
              <td className="num">{p.cwe.length || ""}</td>
              <td className="small mono">{p.attack.join(", ")}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No patterns match.</div>}
        {list.length > SHOWN && <p className="small mut" style={{ padding: 12 }}>Showing {SHOWN} of {list.length}. Narrow the search to see the rest.</p>}
      </div>
      <p className="small mut">{c.notice}</p>
    </>
  );
}
