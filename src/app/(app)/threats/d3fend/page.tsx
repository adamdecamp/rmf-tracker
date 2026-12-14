import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { d3fendData } from "@/lib/threat-catalogs";
import { attackCounteredBy, search, D3FEND_TACTICS } from "@/lib/threat-catalogs-core";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "D3FEND countermeasures" };

export default async function D3fendTechniques({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const d = d3fendData();
  const counters = attackCounteredBy(d);
  const tactic = d.tactics.includes(sp.tactic) ? sp.tactic : "";
  const list = search(d.techniques, sp.q ?? "").filter((t) => !tactic || t.tactic === tactic);
  const filtered = !!(sp.q || tactic);
  const depth = (id: string | null, n = 0): number => { const t = id ? d.techniques.find((x) => x.id === id) : null; return t?.parent ? depth(t.parent, n + 1) : n; };
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>D3FEND countermeasures</h1><div className="sub">MITRE D3FEND {d.version}: defensive techniques, and the ATT&amp;CK techniques each one counters</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Search<input name="q" defaultValue={sp.q ?? ""} placeholder="multi-factor, D3-MFA, file analysis" /></label>
          <label className="f">Tactic<KeyedSelect name="tactic" defaultValue={tactic}><option value="">All tactics</option>{d.tactics.map((t) => <option key={t} value={t}>{t}</option>)}</KeyedSelect></label>
        </div>
        <button>Show</button>
      </form>
      {d.tactics.filter((t) => !tactic || t === tactic).map((tac) => {
        const ts = list.filter((t) => t.tactic === tac);
        if (!ts.length) return null;
        return (
          <div className="card tight" key={tac}>
            <h2 style={{ padding: "16px 16px 0" }}>{tac} <span className="small mut">{D3FEND_TACTICS[tac] ?? ""}</span></h2>
            <table>
              <thead><tr><th scope="col">Technique</th><th scope="col" className="num">ATT&amp;CK techniques countered</th></tr></thead>
              <tbody>{ts.map((t) => (
                <tr key={t.id}>
                  <td style={{ paddingLeft: 12 + (filtered ? 0 : depth(t.id) * 18) }}><Link href={`/threats/d3fend/${t.id}`}><span className="mono small">{t.id}</span> <b>{t.name}</b></Link></td>
                  <td className="num">{counters.get(t.id)?.length || ""}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        );
      })}
      {!list.length && <div className="card empty">No countermeasures match.</div>}
      <p className="small mut">{d.notice}</p>
    </>
  );
}
