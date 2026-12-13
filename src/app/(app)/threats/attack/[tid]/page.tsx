import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { q } from "@/lib/db";
import { attackData, techniquesInIntel, systemCoverage } from "@/lib/attack";
import { attackUrl, parentOf, COVERAGE, TECHNIQUE_ID } from "@/lib/attack-core";
import { Chip } from "@/components/ui";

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
      <p className="small mut">{data.notice}</p>
    </>
  );
}
