import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { atlasData } from "@/lib/threat-catalogs";
import { attackData } from "@/lib/attack";
import { atlasIndex, search } from "@/lib/threat-catalogs-core";
import { KeyedSelect } from "@/components/ui";

export const metadata = { title: "ATLAS: attacks on AI systems" };

export default async function AtlasTechniques({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const a = atlasData();
  const { mitigationsOf } = atlasIndex(a);
  const tactic = a.tactics.find((t) => t.id === sp.tactic) ?? null;
  const subs = sp.subs === "1" || !!sp.q;
  const list = search(a.techniques, sp.q ?? "").filter((t) => (!tactic || t.tactics.includes(tactic.id)) && (subs || !t.parent));
  const tacName = new Map(a.tactics.map((t) => [t.id, t.name]));
  // ATLAS may name an ATT&CK technique newer than the bundled ATT&CK release: shown, but not linked to a page that isn't there.
  const inAttack = new Set(attackData().techniques.map((t) => t.id));
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>ATLAS: attacks on AI systems</h1><div className="sub">MITRE ATLAS {a.version}: adversary tactics and techniques against AI and machine learning, with mitigations</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Search<input name="q" defaultValue={sp.q ?? ""} placeholder="prompt injection, poisoning, AML.T0051" /></label>
          <label className="f">Tactic<KeyedSelect name="tactic" defaultValue={tactic?.id ?? ""}><option value="">All tactics</option>{a.tactics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="subs" value="1" defaultChecked={sp.subs === "1"} /> Include sub-techniques</label>
        <button>Show</button>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Technique</th><th scope="col">Tactics</th><th scope="col">Maturity</th><th scope="col">ATT&amp;CK</th><th scope="col" className="num">Mitigations</th></tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id}>
              <td><Link href={`/threats/atlas/${t.id}`}><span className="mono small">{t.id}</span> <b>{t.name}</b></Link></td>
              <td className="small">{t.tactics.map((x) => tacName.get(x)).join(", ")}</td>
              <td className="small">{t.maturity}</td>
              <td className="small mono">{t.attack ? inAttack.has(t.attack) ? <Link href={`/threats/attack/${t.attack}`}>{t.attack}</Link> : <span title="Not in the bundled ATT&CK release">{t.attack}</span> : ""}</td>
              <td className="num">{mitigationsOf.get(t.id)?.length || ""}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No techniques match.</div>}
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Mitigations</h2>
        <table>
          <thead><tr><th scope="col">Mitigation</th><th scope="col">Kind</th><th scope="col" className="num">Techniques</th></tr></thead>
          <tbody>{a.mitigations.map((m) => (
            <tr key={m.id}><td><Link href={`/threats/atlas/${m.id}`}><span className="mono small">{m.id}</span> <b>{m.name}</b></Link></td><td className="small">{m.categories.join(", ")}</td><td className="num">{m.mitigates.length}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className="small mut">{a.notice}</p>
    </>
  );
}
