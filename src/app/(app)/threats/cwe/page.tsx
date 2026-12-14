import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { capecData, cweData } from "@/lib/threat-catalogs";
import { capecIndex, search } from "@/lib/threat-catalogs-core";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "CWE weaknesses" };

const SHOWN = 250;
const LEVELS = ["Pillar", "Class", "Base", "Variant"];

export default async function CweWeaknesses({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const w = cweData();
  const { byCwe } = capecIndex(capecData());
  const level = LEVELS.includes(sp.level) ? sp.level : "";
  let list = search(w.weaknesses, sp.q ?? "");
  if (level) list = list.filter((x) => x.abstraction === level);
  if (sp.capec === "1") list = list.filter((x) => byCwe.has(x.id));
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>CWE weaknesses</h1><div className="sub">MITRE CWE {w.version}: the kinds of software and hardware flaws that attacks exploit (SA-11, SI-2, RA-5)</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Search<input name="q" defaultValue={sp.q ?? ""} placeholder="injection, CWE-79, hard-coded" /></label>
          <label className="f">Abstraction<KeyedSelect name="level" defaultValue={level}><option value="">All</option>{LEVELS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="capec" value="1" defaultChecked={sp.capec === "1"} /> Only weaknesses a CAPEC attack pattern names</label>
        <button>Show</button>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Weakness</th><th scope="col">Abstraction</th><th scope="col" className="num">Attack patterns</th></tr></thead>
          <tbody>{list.slice(0, SHOWN).map((x) => (
            <tr key={x.id}>
              <td><Link href={`/threats/cwe/${x.id}`}><span className="mono small">{x.id}</span> <b>{x.name}</b></Link></td>
              <td className="small">{x.abstraction}</td><td className="num">{byCwe.get(x.id)?.length || ""}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No weaknesses match.</div>}
        {list.length > SHOWN && <p className="small mut" style={{ padding: 12 }}>Showing {SHOWN} of {list.length}. Narrow the search to see the rest.</p>}
      </div>
      <p className="small mut">{w.notice}</p>
    </>
  );
}
