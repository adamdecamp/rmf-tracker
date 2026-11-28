import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ztData, PILLARS, toOscalId } from "@/lib/zt";
import { Chip } from "@/components/ui";

export const metadata = { title: "Zero Trust reference" };

export default async function ZtReference({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const d = ztData();
  const pillar = sp.pillar && PILLARS.includes(sp.pillar) ? sp.pillar : PILLARS[0];
  const acts = d.acts.filter((a) => a.pillar === pillar);
  const caps = [...new Set(acts.map((a) => a.capId))];
  return (
    <>
      <div className="head"><div><h1>Zero Trust reference</h1><div className="sub">DoD ZT Overlays v1.1 activity-to-control mapping with NSA ZIG phases · dataset v{d.version}, built {d.built}</div></div></div>
      <div className="tabs">{PILLARS.map((p) => <Link key={p} href={`/zero-trust?pillar=${encodeURIComponent(p)}`} className={p === pillar ? "on" : undefined}>{p}</Link>)}</div>
      {caps.map((cap) => {
        const list = acts.filter((a) => a.capId === cap);
        return (
          <div key={cap} className="card">
            <h2><span className="mono">{cap}</span> {list[0].capName}</h2>
            <table className="small"><thead className="sr-only"><tr><th scope="col">Activity</th><th scope="col">Mapped controls</th></tr></thead><tbody>{list.map((a) => (
              <tr key={a.id}>
                <td className="nowrap" style={{ width: 280 }}><b className="mono">{a.id}</b> {a.name}<div><Chip v={a.level} tone={a.level === "Target" ? "info" : ""} /> <span className="mut">ZIG {a.phase === "D" ? "Discovery" : `Phase ${a.phase}`}</span></div></td>
                <td>{a.controls.length ? a.controls.map((c) => <Link key={c} href={`/catalog/${toOscalId(c)}`} className="mono" style={{ marginRight: 8 }}>{c}</Link>) : <span className="mut">No mapped controls in the Overlays</span>}<div className="mut">{a.cite} · confidence {a.conf}</div></td>
              </tr>
            ))}</tbody></table>
          </div>
        );
      })}
      <div className="card">
        <h2>Sources</h2>
        <table className="small"><thead className="sr-only"><tr><th scope="col">Source</th><th scope="col">Publisher</th><th scope="col">Version</th><th scope="col">Used for</th></tr></thead><tbody>{d.sources.map((s, i) => <tr key={i}><td>{s[0]}</td><td>{s[1]}</td><td>{s[2]}</td><td className="mut">{s[5]}</td></tr>)}</tbody></table>
        <p className="small mut">Administrators can replace this dataset with a newer ZT Control Compliance Mapper file under Settings &amp; data.</p>
      </div>
    </>
  );
}
