import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { profile, profiles, profileReqs, profileMappings, editionDiff } from "@/lib/profiles";
import { Flash, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Changes between editions" };

export default async function EditionChanges({ params, searchParams }: { params: Promise<{ pid: string }>; searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const p = profile(Number((await params).pid));
  if (!p) notFound();
  const others = profiles().filter((x) => x.family === p.family && x.id !== p.id);
  const from = others.find((x) => x.id === Number(sp.from)) ?? others[0] ?? null;
  const to = profileReqs(p.id), old = from ? profileReqs(from.id) : [];
  const d = editionDiff(old, to);
  const oldBy = new Map(old.map((r) => [r.ref, r])), newBy = new Map(to.map((r) => [r.ref, r]));
  const oldMaps = from ? profileMappings(from.id).filter((m) => m.review === "Accepted") : [];
  const mapsOn = (ref: string) => oldMaps.filter((m) => m.req_ref === ref);
  const Row = ({ r, kind }: { r: string; kind: "added" | "removed" | "changed" }) => {
    const a = oldBy.get(r), b = newBy.get(r), ms = mapsOn(r);
    return (
      <tr>
        <td><b className="mono">{r}</b></td>
        <td className="small">{kind !== "added" && a ? <><b>{a.title}</b> {a.text}</> : <span className="mut">Not in {from?.edition}</span>}</td>
        <td className="small">{kind !== "removed" && b ? <><b>{b.title}</b> {b.text}</> : <span className="mut">Not in {p.edition}</span>}</td>
        <td className="small">{ms.length ? ms.map((m) => <div key={m.id}><Link href={`/control-library/${m.control_id}`}>{m.control_ref}</Link> {m.relation}</div>) : <span className="mut">—</span>}
          {ms.length > 0 && <div className="mut">{kind === "removed" ? "Not carried: the requirement is gone" : "Offered again at low confidence"}</div>}</td>
      </tr>
    );
  };
  const Section = ({ title, refs, kind }: { title: string; refs: string[]; kind: "added" | "removed" | "changed" }) => refs.length === 0 ? null : (
    <div className="card tight">
      <h2 style={{ padding: "12px 16px 0" }}>{title} <span className="small mut" style={{ fontWeight: 400 }}>{refs.length}</span></h2>
      <div className="tw"><table>
        <thead><tr><th scope="col">Requirement</th><th scope="col">{from?.edition}</th><th scope="col">{p.edition}</th><th scope="col">Accepted mappings in {from?.edition}</th></tr></thead>
        <tbody>{refs.slice(0, 500).map((r) => <Row key={r} r={r} kind={kind} />)}</tbody>
      </table></div>
      {refs.length > 500 && <p className="small mut" style={{ padding: "0 16px" }}>Showing the first 500.</p>}
    </div>
  );
  return (
    <>
      <div className="head"><div><h1>Changes in {p.title} {p.edition}</h1><div className="sub"><Link href={`/frameworks/profiles/${p.id}`}>Back to the profile</Link> · compared by requirement identifier; text is compared ignoring spacing and case</div></div></div>
      <Flash sp={sp} />
      {!from ? <div className="card"><p className="small mut" style={{ margin: 0 }}>No other edition of {p.family} is loaded to compare with.</p></div> : <>
        {others.length > 1 && (
          <form method="get" className="card row" style={{ gap: 8 }}>
            <label className="f">Compare with<KeyedSelect name="from" defaultValue={String(from.id)}>{others.map((o) => <option key={o.id} value={o.id}>{o.title} {o.edition}</option>)}</KeyedSelect></label>
            <button className="sm auto">Compare</button>
          </form>
        )}
        <div className="grid g4">
          <Kpi l="Added" v={d.added.length} />
          <Kpi l="Removed" v={d.removed.length} h={`${d.removed.reduce((n, r) => n + mapsOn(r).length, 0)} accepted mapping(s) not carried`} />
          <Kpi l="Text changed" v={d.changed.length} h={<Link href={`/control-library/suggestions?profile=${p.id}&source=Earlier+edition`}>Carried mappings to review</Link>} />
          <Kpi l="Unchanged" v={d.same} />
        </div>
        <Section title="Changed text" refs={d.changed} kind="changed" />
        <Section title="Added" refs={d.added} kind="added" />
        <Section title="Removed" refs={d.removed} kind="removed" />
      </>}
    </>
  );
}
