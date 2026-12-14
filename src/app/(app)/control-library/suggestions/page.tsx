import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { profiles, profileReqs, libControls, RELATIONS } from "@/lib/profiles";
import { suggestionsFor, dismissedFor, pairKey } from "@/lib/map-suggest";
import { libControlAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Mapping suggestions" };
const SOURCES = ["all", "Earlier edition", "Reference mapping", "Text similarity"] as const;
const MINS = ["0.12", "0.2", "0.3", "0.4"] as const;
const SHOW_MAX = 300;

export default async function Suggestions({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const eds = profiles().filter((p) => p.status === "Active" && p.reqs > 0);
  const p = eds.find((x) => x.id === Number(sp.profile)) ?? eds[0] ?? null;
  const source = (SOURCES as readonly string[]).includes(sp.source) ? sp.source : "all";
  const min = (MINS as readonly string[]).includes(sp.min) ? sp.min : MINS[0];
  const cf = Number(sp.control) || 0, q = (sp.q ?? "").trim().toLowerCase();
  const controls = libControls().filter((c) => c.status === "Active"), cById = new Map(controls.map((c) => [c.id, c]));
  const all = p ? suggestionsFor(p.id, { min: Number(min) }) : [];
  const reqs = p ? profileReqs(p.id) : [], rByRef = new Map(reqs.map((r) => [r.ref, r]));
  const list = all.filter((s) => (source === "all" || s.source === source) && (!cf || s.control_id === cf)
    && (!q || `${s.req_ref} ${rByRef.get(s.req_ref)?.title ?? ""} ${cById.get(s.control_id)?.ref ?? ""} ${cById.get(s.control_id)?.title ?? ""} ${s.basis}`.toLowerCase().includes(q)));
  const dismissed = p ? dismissedFor(p.id) : [];
  const qs = (x: Record<string, string>) => { const o = new URLSearchParams({ ...(p ? { profile: String(p.id) } : {}), ...(source !== "all" ? { source } : {}), ...(min !== MINS[0] ? { min } : {}), ...(cf ? { control: String(cf) } : {}), ...(q ? { q } : {}), ...x }); for (const [k, v] of [...o]) if (!v) o.delete(k); const t = o.toString(); return `/control-library/suggestions${t ? `?${t}` : ""}`; };
  const back = qs({});
  return (
    <>
      <div className="head"><div><h1>Mapping suggestions</h1><div className="sub">Possible mappings between <Link href="/control-library">library controls</Link> and a profile edition&apos;s requirements, worked out in the app from accepted mappings to earlier editions, from a publisher's reference mapping (bundled for NIST CSF 2.0: its informative references to SP 800-53 Rev. 5.2.0, matched to the 800-53 controls a library control cites), and from shared wording. A suggestion is not a mapping: proposing one creates a mapping awaiting review, and it counts toward coverage only once someone else accepts it.</div></div></div>
      <Flash sp={sp} />
      {!p ? <div className="card"><p className="small mut" style={{ margin: 0 }}>No active profile edition with requirements is loaded. Import one on <Link href="/frameworks/profiles">Framework profiles</Link>.</p></div> : <>
        <form className="card row" style={{ gap: 10 }} method="get" action="/control-library/suggestions">
          <label className="f">Profile edition<KeyedSelect name="profile" defaultValue={String(p.id)}>{eds.map((e) => <option key={e.id} value={e.id}>{e.title} {e.edition}</option>)}</KeyedSelect></label>
          <label className="f">Source<KeyedSelect name="source" defaultValue={source}>{SOURCES.map((x) => <option key={x} value={x}>{x === "all" ? "All" : x}</option>)}</KeyedSelect></label>
          <label className="f">Minimum similarity<KeyedSelect name="min" defaultValue={min}>{MINS.map((x) => <option key={x} value={x}>{x}</option>)}</KeyedSelect></label>
          <label className="f">Control<KeyedSelect name="control" defaultValue={String(cf || "")}><option value="">Any</option>{controls.map((c) => <option key={c.id} value={c.id}>{c.ref} {c.title.slice(0, 60)}</option>)}</KeyedSelect></label>
          <label className="f">Search<input name="q" defaultValue={sp.q ?? ""} maxLength={100} /></label>
          <button className="sm auto">Show</button>
        </form>
        <div className="grid g4">
          <Kpi l="Suggestions" v={list.length} h={list.length !== all.length ? `of ${all.length} before filters` : undefined} />
          <Kpi l="From an earlier edition" v={list.filter((s) => s.source === "Earlier edition").length} h="Accepted there, same requirement ID" />
          <Kpi l="From a reference mapping" v={list.filter((s) => s.source === "Reference mapping").length} h="Publisher's informative references" />
          <Kpi l="From shared wording" v={list.filter((s) => s.source === "Text similarity").length} h="Low or medium confidence" />
          <Kpi l="Dismissed" v={dismissed.length} />
        </div>
        {controls.length === 0 && <div className="card"><p className="small mut" style={{ margin: 0 }}>The control library has no active controls, so there is nothing to suggest. <Link href="/control-library">Add controls</Link> first.</p></div>}
        <form action={libControlAction} className="card tight">
          <Back to={back} /><Hidden name="profile_id" value={p.id} />
          <div className="tw"><table>
            <thead><tr><th scope="col"><span className="sr-only">Choose</span></th><th scope="col">Requirement</th><th scope="col">Control</th><th scope="col">Source and basis</th><th scope="col">Suggested</th></tr></thead>
            <tbody>{list.length === 0 ? <tr><td colSpan={5} className="small mut">No suggestions{all.length ? " match these filters" : " for this edition: every likely pair is mapped or dismissed, or nothing in the library shares enough wording"}.</td></tr>
              : list.slice(0, SHOW_MAX).map((s) => { const r = rByRef.get(s.req_ref), c = cById.get(s.control_id); const k = pairKey(s.control_id, s.req_ref); return (
                <tr key={k}>
                  <td>{!!u.is_admin && <input type="checkbox" name="pick" value={k} aria-label={`Choose ${c?.ref ?? s.control_id} for ${s.req_ref}`} />}</td>
                  <td><b className="mono">{s.req_ref}</b> {r?.title}{r?.text && <div className="small mut">{r.text.length > 220 ? `${r.text.slice(0, 220)}…` : r.text}</div>}</td>
                  <td><Link href={`/control-library/${s.control_id}`}><b className="mono">{c?.ref}</b> {c?.title}</Link></td>
                  <td className="small"><Chip v={s.source} tone={s.source === "Earlier edition" ? "ok" : s.source === "Reference mapping" ? "ok" : "info"} /> {s.basis}</td>
                  <td className="small">{s.relation}<div className="mut">{s.confidence} confidence</div></td>
                </tr>); })}</tbody>
          </table></div>
          {list.length > SHOW_MAX && <p className="small mut" style={{ padding: "0 16px" }}>Showing the first {SHOW_MAX}; narrow the filters to see the rest.</p>}
          {!!u.is_admin && list.length > 0 && (
            <div className="row" style={{ gap: 8, padding: "8px 16px 16px" }}>
              <label className="f">Relationship<KeyedSelect name="relation" defaultValue=""><option value="">As suggested</option>{RELATIONS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
              <label className="f" style={{ flex: 1 }}>Note (added to the rationale, or the reason for dismissing)<input name="note" maxLength={1000} /></label>
              <button className="sm pri" name="op" value="propose-suggested">Propose selected</button>
              <button className="sm" name="op" value="dismiss-suggested">Dismiss selected</button>
            </div>
          )}
        </form>
        {dismissed.length > 0 && (
          <div className="card">
            <h2>Dismissed for {p.title} {p.edition}</h2>
            <ul className="small" style={{ paddingLeft: 0, listStyle: "none" }}>{dismissed.slice(0, 200).map((d) => (
              <li key={d.id} className="row" style={{ gap: 8, marginBottom: 4 }}><span><b className="mono">{d.control_ref}</b> → <b className="mono">{d.req_ref}</b> <span className="mut">dismissed {d.dismissed_at.slice(0, 10)}{d.by ? ` by ${d.by}` : ""}{d.note ? `: ${d.note}` : ""}</span></span>
                {!!u.is_admin && <form action={libControlAction}><Back to={back} /><Hidden name="op" value="restore-suggested" /><Hidden name="dismissed_id" value={d.id} /><button className="sm" aria-label={`Offer ${d.control_ref} for ${d.req_ref} again`}>Offer again</button></form>}</li>
            ))}</ul>
          </div>
        )}
      </>}
    </>
  );
}
