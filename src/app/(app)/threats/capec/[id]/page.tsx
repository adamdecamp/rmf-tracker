import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { attackData } from "@/lib/attack";
import { capecData, cweData } from "@/lib/threat-catalogs";
import { byId, capecUrl, childrenOf, CAPEC_ID } from "@/lib/threat-catalogs-core";

export const metadata = { title: "CAPEC attack pattern" };

export default async function CapecPattern({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!CAPEC_ID.test(id)) notFound();
  const c = capecData();
  const all = byId(c.patterns);
  const p = all.get(id);
  if (!p) notFound();
  const kids = childrenOf(c.patterns).get(id) ?? [];
  const cwe = byId(cweData().weaknesses);
  const attack = byId(attackData().techniques);
  const link = (x: string) => all.has(x) ? <Link href={`/threats/capec/${x}`}>{all.get(x)!.name}</Link> : <span className="mono">{x}</span>;
  return (
    <>
      <p><Link href="/threats/capec">← CAPEC attack patterns</Link></p>
      <div className="head"><div><h1><span className="mono">{p.id}</span> {p.name}</h1>
        <div className="sub">{p.abstraction} pattern{p.likelihood && <> · Likelihood {p.likelihood}</>}{p.severity && <> · Typical severity {p.severity}</>}</div></div></div>
      <div className="card">
        <p>{p.summary}</p>
        {p.parents.length > 0 && <p className="small">A kind of {p.parents.map((x, i) => <span key={x}>{i > 0 && ", "}{link(x)}</span>)}.</p>}
        {kids.length > 0 && <p className="small">More specific patterns: {kids.map((k, i) => <span key={k.id}>{i > 0 && ", "}<Link href={`/threats/capec/${k.id}`}>{k.name}</Link></span>)}.</p>}
        <p className="small mut">Full entry, with prerequisites, execution flow and mitigations: <span className="mono">{capecUrl(p.id)}</span></p>
      </div>
      <div className="grid g2">
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>Weaknesses it exploits (CWE)</h2>
          {p.cwe.length ? <table><tbody>{p.cwe.map((w) => (
            <tr key={w}><td className="mono">{cwe.has(w) ? <Link href={`/threats/cwe/${w}`}>{w}</Link> : w}</td><td>{cwe.get(w)?.name ?? <span className="mut">deprecated in CWE {cweData().version}</span>}</td></tr>
          ))}</tbody></table> : <div className="empty">CAPEC names no weakness for this pattern.</div>}
        </div>
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>ATT&amp;CK techniques</h2>
          {p.attack.length ? <table><tbody>{p.attack.map((t) => (
            <tr key={t}><td className="mono">{attack.has(t) ? <Link href={`/threats/attack/${t}`}>{t}</Link> : t}</td><td>{attack.get(t)?.name ?? <span className="mut">not in ATT&amp;CK Enterprise {attackData().version}</span>}</td></tr>
          ))}</tbody></table> : <div className="empty">CAPEC maps this pattern to no ATT&amp;CK technique.</div>}
        </div>
      </div>
      <p className="small mut">{c.notice}</p>
    </>
  );
}
