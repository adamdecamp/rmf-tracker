import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { attackData } from "@/lib/attack";
import { atlasData } from "@/lib/threat-catalogs";
import { atlasIndex, atlasUrl, byId, childrenOf, ATLAS_ID } from "@/lib/threat-catalogs-core";

export const metadata = { title: "ATLAS entry" };

export default async function AtlasEntry({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!ATLAS_ID.test(id)) notFound();
  const a = atlasData();
  const techniques = byId(a.techniques);
  const tacName = new Map(a.tactics.map((t) => [t.id, t.name]));
  const back = <p><Link href="/threats/atlas">← ATLAS</Link></p>;
  const m = a.mitigations.find((x) => x.id === id);
  if (m) return (
    <>
      {back}
      <div className="head"><div><h1><span className="mono">{m.id}</span> {m.name}</h1><div className="sub">ATLAS mitigation{m.categories.length > 0 && <> · {m.categories.join(", ")}</>}</div></div></div>
      <div className="card"><p>{m.summary}</p><p className="small mut">Full entry: <span className="mono">{atlasUrl(m.id)}</span></p></div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Mitigates</h2>
        <table><tbody>{m.mitigates.map((t) => (
          <tr key={t}><td className="mono"><Link href={`/threats/atlas/${t}`}>{t}</Link></td><td>{techniques.get(t)?.name}</td></tr>
        ))}</tbody></table>
      </div>
      <p className="small mut">{a.notice}</p>
    </>
  );
  const tac = a.tactics.find((x) => x.id === id);
  if (tac) return (
    <>
      {back}
      <div className="head"><div><h1><span className="mono">{tac.id}</span> {tac.name}</h1><div className="sub">ATLAS tactic</div></div></div>
      <div className="card"><p>{tac.summary}</p></div>
      <div className="card tight"><table><tbody>{a.techniques.filter((t) => t.tactics.includes(tac.id) && !t.parent).map((t) => (
        <tr key={t.id}><td className="mono"><Link href={`/threats/atlas/${t.id}`}>{t.id}</Link></td><td>{t.name}</td></tr>
      ))}</tbody></table></div>
      <p className="small mut">{a.notice}</p>
    </>
  );
  const t = techniques.get(id);
  if (!t) notFound();
  const parent = t.parent ? techniques.get(t.parent) : null;
  const subs = childrenOf(a.techniques).get(id) ?? [];
  const mits = atlasIndex(a).mitigationsOf.get(id) ?? [];
  const att = t.attack ? attackData().techniques.find((x) => x.id === t.attack) : null;
  return (
    <>
      {back}
      <div className="head"><div><h1><span className="mono">{t.id}</span> {t.name}</h1>
        <div className="sub">{t.tactics.map((x, i) => <span key={x}>{i > 0 && ", "}<Link href={`/threats/atlas/${x}`}>{tacName.get(x)}</Link></span>)}{t.maturity && <> · {t.maturity}</>}</div></div></div>
      <div className="card">
        <p>{t.summary}</p>
        {parent && <p className="small">Sub-technique of <Link href={`/threats/atlas/${parent.id}`}>{parent.name}</Link>.</p>}
        {subs.length > 0 && <p className="small">Sub-techniques: {subs.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/threats/atlas/${x.id}`}>{x.name}</Link></span>)}.</p>}
        {t.attack && <p className="small">Adapted from ATT&amp;CK {att ? <Link href={`/threats/attack/${att.id}`}><span className="mono">{att.id}</span> {att.name}</Link> : <span className="mono">{t.attack}</span>}, where the SP 800-53 mappings apply.</p>}
        <p className="small mut">Maturity says how far ATLAS has seen the technique go: Feasible (shown in research), Demonstrated (shown against a real system) or Realized (used by adversaries). Full entry, with case studies: <span className="mono">{atlasUrl(t.id)}</span></p>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>ATLAS mitigations</h2>
        {mits.length ? <table><tbody>{mits.map((x) => (
          <tr key={x.id}><td className="mono"><Link href={`/threats/atlas/${x.id}`}>{x.id}</Link></td><td>{x.name}</td><td className="small">{x.categories.join(", ")}</td></tr>
        ))}</tbody></table> : <div className="empty">ATLAS lists no mitigation for this technique.</div>}
      </div>
      <p className="small mut">{a.notice}</p>
    </>
  );
}
