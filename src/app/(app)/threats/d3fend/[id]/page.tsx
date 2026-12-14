import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { attackData } from "@/lib/attack";
import { d3fendData } from "@/lib/threat-catalogs";
import { attackCounteredBy, byId, childrenOf, d3fendUrl, D3FEND_ID, D3FEND_TACTICS } from "@/lib/threat-catalogs-core";

export const metadata = { title: "D3FEND countermeasure" };

const SHOWN = 300;

export default async function D3fendTechnique({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!D3FEND_ID.test(id)) notFound();
  const d = d3fendData();
  const all = byId(d.techniques);
  const t = all.get(id);
  if (!t) notFound();
  const kids = childrenOf(d.techniques).get(id) ?? [];
  const chain: typeof t[] = [];
  for (let p = t.parent ? all.get(t.parent) : undefined; p; p = p.parent ? all.get(p.parent) : undefined) chain.unshift(p);
  const attack = byId(attackData().techniques);
  const countered = attackCounteredBy(d).get(id) ?? [];
  return (
    <>
      <p><Link href="/threats/d3fend">← D3FEND countermeasures</Link></p>
      <div className="head"><div><h1><span className="mono">{t.id}</span> {t.name}</h1><div className="sub">{t.tactic}: {D3FEND_TACTICS[t.tactic] ?? ""}</div></div></div>
      <div className="card">
        {t.summary ? <p>{t.summary}</p> : <p className="mut">D3FEND gives this grouping no definition of its own; see the techniques under it.</p>}
        {chain.length > 0 && <p className="small">Under {chain.map((p, i) => <span key={p.id}>{i > 0 && " › "}<Link href={`/threats/d3fend/${p.id}`}>{p.name}</Link></span>)}.</p>}
        {kids.length > 0 && <p className="small">Narrower techniques: {kids.map((k, i) => <span key={k.id}>{i > 0 && ", "}<Link href={`/threats/d3fend/${k.id}`}>{k.name}</Link></span>)}.</p>}
        <p className="small mut">Full entry, with how it works and the digital artifacts it acts on: <span className="mono">{d3fendUrl(t.id)}</span></p>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Counters these ATT&amp;CK techniques <span className="small mut">{countered.length}</span></h2>
        {countered.length ? <table><tbody>{countered.slice(0, SHOWN).map((a) => (
          <tr key={a}><td className="mono">{attack.has(a) ? <Link href={`/threats/attack/${a}`}>{a}</Link> : a}</td><td>{attack.get(a)?.name ?? <span className="mut">not in ATT&amp;CK Enterprise {attackData().version}</span>}</td></tr>
        ))}</tbody></table> : <div className="empty">D3FEND infers no ATT&amp;CK techniques for this countermeasure{kids.length ? "; the narrower techniques may have some" : ""}.</div>}
        {countered.length > SHOWN && <p className="small mut" style={{ padding: 12 }}>Showing {SHOWN} of {countered.length}.</p>}
      </div>
      <p className="small mut">D3FEND relates countermeasures to ATT&amp;CK through the digital artifacts both act on; the links are inferred, not tested. {d.notice}</p>
    </>
  );
}
