import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { q } from "@/lib/db";
import { attackData, techniquesInIntel, systemCoverage } from "@/lib/attack";
import { attackUrl, parentOf, COVERAGE, TECHNIQUE_ID } from "@/lib/attack-core";
import { Chip } from "@/components/ui";
import { threatCatalogs } from "@/lib/threat-catalogs";
import { atlasIndex, byId, capecIndex } from "@/lib/threat-catalogs-core";

export const metadata = { title: "ATT&CK technique" };

export default async function AttackTechnique({ params }: { params: Promise<{ tid: string }> }) {
  const u = await requireUser();
  const { tid } = await params;
  const id = decodeURIComponent(tid).toUpperCase();
  if (!TECHNIQUE_ID.test(id)) notFound();
  const data = attackData();
  const t = data.techniques.find((x) => x.id === id);
  if (!t) notFound();
  const parent = parentOf(id) ? data.techniques.find((x) => x.id === parentOf(id)) : null;
  const subs = data.techniques.filter((x) => parentOf(x.id) === id);
  const mapped = data.mitigatedBy[id] ?? [];
  const ctl = new Map((await q.all<{ id: string; label: string; title: string }>("SELECT id, label, title FROM controls WHERE rev = 'rev5' AND id NOT LIKE '%.%'")).map((r) => [r.id, r]));
  const intel = (await techniquesInIntel()).get(id) ?? 0;
  const tacName = new Map(data.tactics.map((x) => [x.short, x.name]));
  const vis = visibleSystemIds(u);
  const systems = (await q.all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name")).filter((s) => vis === "all" || vis.includes(s.id));
  const cat = threatCatalogs();
  const d3 = byId(cat.d3fend.techniques);
  // D3FEND maps some techniques only through their sub-techniques: show those, and say so.
  const own = cat.d3fend.countersAttack[id] ?? [];
  const fromSubs = own.length ? [] : [...new Set(subs.flatMap((x) => cat.d3fend.countersAttack[x.id] ?? []))];
  const counters = (own.length ? own : fromSubs).map((x) => d3.get(x)!).filter(Boolean);
  const patterns = capecIndex(cat.capec).byAttack.get(id) ?? [];
  const aiTechniques = atlasIndex(cat.atlas).byAttack.get(id) ?? [];
  const engagePairs = cat.engage.byAttack[id] ?? [];
  const engageActs = byId(cat.engage.activities);
  const engageRows = [...new Set(engagePairs.map((p) => p.activity))].map((a) => ({ a: engageActs.get(a)!, v: engagePairs.filter((p) => p.activity === a).map((p) => cat.engage.vulnerabilities[p.vulnerability]) })).filter((r) => r.a);
  const yours = mapped.length ? await Promise.all(systems.map(async (s) => ({ s, c: (await systemCoverage(s.id)).find((r) => r.technique.id === id)! }))) : [];
  return (
    <>
      <p><Link href="/threats/attack">← ATT&amp;CK techniques</Link></p>
      <div className="head"><div><h1><span className="mono">{t.id}</span> {t.name}</h1>
        <div className="sub">{t.tactics.map((x) => tacName.get(x)).join(", ")}{t.platforms.length > 0 && <> · {t.platforms.join(", ")}</>}</div></div></div>
      <div className="card">
        <p>{t.summary}</p>
        {parent && <p className="small">Sub-technique of <Link href={`/threats/attack/${parent.id}`}><span className="mono">{parent.id}</span> {parent.name}</Link>.</p>}
        {subs.length > 0 && <p className="small">Sub-techniques: {subs.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/threats/attack/${x.id}`}>{x.name}</Link></span>)}.</p>}
        {intel > 0 && <p className="small"><Chip v={`Named in ${intel} threat intelligence object${intel === 1 ? "" : "s"}`} tone="warn" /> <Link href="/integrations/threat-intel">Threat intelligence</Link></p>}
        <p className="small mut">Full entry, with procedure examples and detection: <span className="mono">{attackUrl(t.id)}</span></p>
      </div>
      <div className="grid g2">
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>Mitigated by (SP 800-53 Rev. 5)</h2>
          {mapped.length ? <table><tbody>{mapped.map((c) => (
            <tr key={c}><td className="mono"><Link href={`/catalog/${c}`}>{ctl.get(c)?.label ?? c.toUpperCase()}</Link></td><td>{ctl.get(c)?.title ?? ""}</td></tr>
          ))}</tbody></table> : <div className="empty">{data.unmappable.includes(id) ? COVERAGE.unmappable.why : COVERAGE.unmapped.why}</div>}
        </div>
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>Your systems</h2>
          {yours.length ? <table><tbody>{yours.map(({ s, c }) => (
            <tr key={s.id}><td><Link href={`/systems/${s.id}/threats`}>{s.name}</Link></td><td><Chip v={COVERAGE[c.coverage].label} tone={COVERAGE[c.coverage].tone} /></td>
              <td className="small mono">{c.controls.filter((x) => x.state === "implemented").map((x) => ctl.get(x.id)?.label ?? x.id).join(", ")}</td></tr>
          ))}</tbody></table> : <div className="empty">{mapped.length ? "No systems you can open." : "Nothing to compare without mapped controls."}</div>}
        </div>
      </div>
      <div className="grid g2">
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>D3FEND countermeasures <span className="small mut">{counters.length}</span></h2>
          {counters.length ? <table><tbody>{cat.d3fend.tactics.flatMap((tac) => counters.filter((x) => x.tactic === tac).map((x) => (
            <tr key={x.id}><td className="small">{tac}</td><td><Link href={`/threats/d3fend/${x.id}`}>{x.name}</Link></td></tr>
          )))}</tbody></table> : <div className="empty">D3FEND infers no countermeasure for this technique.</div>}
          {fromSubs.length > 0 && <p className="small mut" style={{ padding: "0 16px 12px" }}>D3FEND maps these through the sub-techniques.</p>}
        </div>
        <div className="card tight">
          <h2 style={{ padding: "16px 16px 0" }}>CAPEC attack patterns</h2>
          {patterns.length ? <table><tbody>{patterns.map((p) => (
            <tr key={p.id}><td className="mono"><Link href={`/threats/capec/${p.id}`}>{p.id}</Link></td><td>{p.name}</td></tr>
          ))}</tbody></table> : <div className="empty">No CAPEC pattern maps to this technique.</div>}
          {aiTechniques.length > 0 && <>
            <h2 style={{ padding: "16px 16px 0" }}>Adapted in ATLAS for AI systems</h2>
            <table><tbody>{aiTechniques.map((x) => (
              <tr key={x.id}><td className="mono"><Link href={`/threats/atlas/${x.id}`}>{x.id}</Link></td><td>{x.name}</td></tr>
            ))}</tbody></table>
          </>}
        </div>
      </div>
      {engageRows.length > 0 && <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Adversary engagement (MITRE Engage)</h2>
        <table><tbody>{engageRows.map((r) => (
          <tr key={r.a.id}><td style={{ width: "28%" }}><Link href={`/threats/engage/${r.a.id}`}>{r.a.name}</Link></td><td className="small">{[...new Set(r.v)].map((v) => <div key={v}>{v}</div>)}</td></tr>
        ))}</tbody></table>
      </div>}
      <p className="small mut">{data.notice} {engageRows.length > 0 && cat.engage.notice} {counters.length > 0 && cat.d3fend.notice} {patterns.length > 0 && cat.capec.notice} {aiTechniques.length > 0 && cat.atlas.notice}</p>
    </>
  );
}
