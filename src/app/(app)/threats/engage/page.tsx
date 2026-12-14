import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { engageData } from "@/lib/threat-catalogs";
import { byId } from "@/lib/threat-catalogs-core";

export const metadata = { title: "MITRE Engage" };

export default async function EngageMatrix() {
  await requireUser();
  const e = engageData();
  const acts = byId(e.activities), appr = byId(e.approaches);
  const counts = new Map<string, number>();
  for (const pairs of Object.values(e.byAttack)) for (const a of new Set(pairs.map((p) => p.activity))) counts.set(a, (counts.get(a) ?? 0) + 1);
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>MITRE Engage</h1><div className="sub">Engage {e.version}: adversary engagement, denial and deception, planned from goals to approaches to activities (SC-26, SC-30, SC-35)</div></div></div>
      <div className="card">
        <p className="small">Engage helps plan defensive operations that go beyond blocking: exposing an adversary who is already inside, affecting their operation, and eliciting information about them. Its <b>strategic</b> goals (Prepare, Understand) frame an operation before and after it; its <b>engagement</b> goals are pursued through approaches, and each approach through activities. Each engagement activity names the ATT&amp;CK techniques where an adversary is open to it, and the vulnerability in their behavior it uses. Deception and engagement need authorization of their own, under the organization&apos;s rules of engagement.</p>
      </div>
      {e.goals.map((g) => (
        <div className="card tight" key={g.id}>
          <h2 style={{ padding: "16px 16px 0" }}>{g.name} <span className="small mut">{g.kind} goal · {g.summary}</span></h2>
          <table>
            <thead><tr><th scope="col">Approach</th><th scope="col">Activities</th></tr></thead>
            <tbody>{g.approaches.map((aid) => { const a = appr.get(aid); if (!a) return null; return (
              <tr key={aid}>
                <td style={{ width: "30%" }}><b>{a.name}</b><div className="small mut">{a.summary}</div></td>
                <td className="small">{a.activities.map((x, i) => <span key={x}>{i > 0 && ", "}<Link href={`/threats/engage/${x}`}>{acts.get(x)?.name ?? x}</Link>{counts.get(x) ? <span className="mut"> ({counts.get(x)})</span> : null}</span>)}</td>
              </tr>
            ); })}</tbody>
          </table>
        </div>
      ))}
      <p className="small mut">Numbers in brackets: ATT&amp;CK techniques the activity engages. {e.notice}</p>
    </>
  );
}
