import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { attackData, techniquesInIntel } from "@/lib/attack";
import { searchTechniques, techniquesByControl } from "@/lib/attack-core";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "ATT&CK techniques" };

const SHOWN = 250;

export default async function AttackTechniques({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const data = attackData();
  const intel = await techniquesInIntel();
  const control = (sp.control ?? "").toLowerCase().replace(/^r4_/, "");
  const byControl = control ? techniquesByControl(data).get(control) ?? [] : null;
  const tactic = data.tactics.find((t) => t.short === sp.tactic) ?? null;
  let list = searchTechniques(data.techniques, sp.q ?? "");
  if (tactic) list = list.filter((t) => t.tactics.includes(tactic.short));
  if (byControl) list = list.filter((t) => byControl.includes(t.id));
  if (sp.intel) list = list.filter((t) => intel.has(t.id));
  if (sp.subs !== "1") list = list.filter((t) => !t.id.includes(".") || byControl || sp.q || sp.intel);
  const labels = new Map((await q.all<{ id: string; label: string }>("SELECT id, label FROM controls WHERE rev = 'rev5' AND id NOT LIKE '%.%'")).map((r) => [r.id, r.label]));
  const tacName = new Map(data.tactics.map((t) => [t.short, t.name]));
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>ATT&amp;CK techniques</h1><div className="sub">Enterprise v{data.version}, with the SP 800-53 Rev. 5 controls that mitigate each</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Search<input name="q" defaultValue={sp.q ?? ""} placeholder="phishing, T1078, valid accounts" /></label>
          <label className="f">Tactic<KeyedSelect name="tactic" defaultValue={tactic?.short ?? ""}><option value="">All tactics</option>{data.tactics.map((t) => <option key={t.short} value={t.short}>{t.name}</option>)}</KeyedSelect></label>
          <label className="f">Mitigated by control<input name="control" defaultValue={sp.control ?? ""} placeholder="ac-2" /></label>
        </div>
        <label className="chk"><input type="checkbox" name="subs" value="1" defaultChecked={sp.subs === "1"} /> Include sub-techniques</label>
        <label className="chk"><input type="checkbox" name="intel" value="1" defaultChecked={!!sp.intel} /> Only techniques named in imported threat intelligence</label>
        <button>Show</button>
      </form>
      {byControl && <p className="small">{labels.get(control) ?? control.toUpperCase()} helps mitigate <b>{byControl.length}</b> techniques and sub-techniques, according to the mappings.</p>}
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Technique</th><th scope="col">Tactics</th><th scope="col">Mitigated by</th><th scope="col" className="num">In intel</th></tr></thead>
          <tbody>{list.slice(0, SHOWN).map((t) => {
            const cs = data.mitigatedBy[t.id] ?? [];
            return (
              <tr key={t.id}>
                <td><Link href={`/threats/attack/${t.id}`}><span className="mono">{t.id}</span> <b>{t.name}</b></Link></td>
                <td className="small">{t.tactics.map((x) => tacName.get(x)).join(", ")}</td>
                <td className="small mono">{cs.length ? cs.map((c) => labels.get(c) ?? c.toUpperCase()).join(", ") : data.unmappable.includes(t.id) ? <span className="mut">no 800-53 mitigation</span> : <span className="mut">not mapped</span>}</td>
                <td className="num">{intel.get(t.id) ?? ""}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!list.length && <div className="empty">No techniques match.</div>}
        {list.length > SHOWN && <p className="small mut" style={{ padding: 12 }}>Showing {SHOWN} of {list.length}. Narrow the search to see the rest.</p>}
      </div>
      <p className="small mut">{data.notice}</p>
    </>
  );
}
