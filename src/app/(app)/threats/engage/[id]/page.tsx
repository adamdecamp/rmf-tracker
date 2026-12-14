import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { attackData } from "@/lib/attack";
import { engageData } from "@/lib/threat-catalogs";
import { byId, engageByActivity, ENGAGE_ID } from "@/lib/threat-catalogs-core";

export const metadata = { title: "Engage activity" };

export default async function EngageActivity({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = decodeURIComponent((await params).id).toUpperCase();
  if (!ENGAGE_ID.test(id)) notFound();
  const e = engageData();
  const a = e.activities.find((x) => x.id === id);
  if (!a) notFound();
  const appr = byId(e.approaches);
  const rows = engageByActivity(e).get(id) ?? [];
  const attack = byId(attackData().techniques);
  return (
    <>
      <p><Link href="/threats/engage">← MITRE Engage</Link></p>
      <div className="head"><div><h1><span className="mono">{a.id}</span> {a.name}</h1>
        <div className="sub">{a.kind} activity · {a.approaches.map((x) => appr.get(x)?.name ?? x).join(", ")}</div></div></div>
      <div className="card">
        <p><b>{a.summary}</b></p>
        {a.detail && a.detail !== a.summary && <p>{a.detail}</p>}
        <p className="small mut">Full entry, with implementation considerations and references: engage.mitre.org</p>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>ATT&amp;CK techniques it engages <span className="small mut">{rows.length}</span></h2>
        {rows.length ? <table>
          <thead><tr><th scope="col">Technique</th><th scope="col">Adversary vulnerability</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.attack}>
              <td style={{ width: "32%" }}><span className="mono">{attack.has(r.attack) ? <Link href={`/threats/attack/${r.attack}`}>{r.attack}</Link> : r.attack}</span> {attack.get(r.attack)?.name}</td>
              <td className="small">{r.vulnerabilities.map((v) => <div key={v}>{e.vulnerabilities[v]}</div>)}</td>
            </tr>
          ))}</tbody>
        </table> : <div className="empty">{a.kind === "Strategic" ? "Strategic activities frame an operation and are not tied to ATT&CK techniques." : "Engage ties this activity to no ATT&CK technique."}</div>}
      </div>
      <p className="small mut">{e.notice}</p>
    </>
  );
}
