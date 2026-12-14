import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { capecData, cweData } from "@/lib/threat-catalogs";
import { byId, capecIndex, childrenOf, cweUrl, CWE_ID } from "@/lib/threat-catalogs-core";

export const metadata = { title: "CWE weakness" };

export default async function CweWeakness({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!CWE_ID.test(id)) notFound();
  const w = cweData();
  const all = byId(w.weaknesses);
  const x = all.get(id);
  if (!x) notFound();
  const kids = childrenOf(w.weaknesses).get(id) ?? [];
  const patterns = capecIndex(capecData()).byCwe.get(id) ?? [];
  return (
    <>
      <p><Link href="/threats/cwe">← CWE weaknesses</Link></p>
      <div className="head"><div><h1><span className="mono">{x.id}</span> {x.name}</h1><div className="sub">{x.abstraction} weakness</div></div></div>
      <div className="card">
        <p>{x.summary}</p>
        {x.parents.length > 0 && <p className="small">A kind of {x.parents.map((p, i) => <span key={p}>{i > 0 && ", "}{all.has(p) ? <Link href={`/threats/cwe/${p}`}>{all.get(p)!.name}</Link> : <span className="mono">{p}</span>}</span>)}.</p>}
        {kids.length > 0 && <p className="small">More specific weaknesses: {kids.map((k, i) => <span key={k.id}>{i > 0 && ", "}<Link href={`/threats/cwe/${k.id}`}>{k.name}</Link></span>)}.</p>}
        <p className="small mut">Full entry, with consequences, examples and mitigations: <span className="mono">{cweUrl(x.id)}</span></p>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Attack patterns that exploit it (CAPEC)</h2>
        {patterns.length ? <table><tbody>{patterns.map((p) => (
          <tr key={p.id}><td className="mono"><Link href={`/threats/capec/${p.id}`}>{p.id}</Link></td><td>{p.name}</td><td className="small">{p.severity}</td></tr>
        ))}</tbody></table> : <div className="empty">No CAPEC pattern names this weakness.</div>}
      </div>
      <p className="small mut">{w.notice}</p>
    </>
  );
}
