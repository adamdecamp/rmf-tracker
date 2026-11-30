import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { libControl, controlMappings, profiles, profileReqs, assessable, RELATIONS, CONFIDENCE } from "@/lib/profiles";
import { libControlAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { MappingReview } from "@/components/MappingReview";

export const metadata = { title: "Library control" };
const REVIEW_TONE: Record<string, string> = { Accepted: "ok", "Awaiting review": "warn", Rejected: "bad" };

export default async function LibControlPage({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const c = libControl(Number((await params).cid));
  if (!c) notFound();
  const maps = controlMappings(c.id), profs = profiles().filter((p) => p.status === "Active");
  const pick = profs.find((p) => p.id === Number(sp.p)) ?? null;
  const reqs = pick ? profileReqs(pick.id).filter(assessable) : [];
  const users = all<{ id: number; display_name: string }>("SELECT id, display_name FROM users WHERE active = 1 OR id = ? ORDER BY display_name", c.owner_id ?? 0);
  const back = `/control-library/${c.id}`;
  return (
    <>
      <div className="head"><div><h1><span className="mono">{c.ref}</span> {c.title}</h1><div className="sub"><Link href="/control-library">Control library</Link> · owner {c.owner ?? "none"} · <Chip v={c.status} tone={c.status === "Active" ? "ok" : ""} /></div></div></div>
      <Flash sp={sp} />
      {c.statement && <div className="card"><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{c.statement}</p></div>}
      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Mapped requirements</h2>
        <div className="tw"><table>
          <thead><tr><th scope="col">Profile and requirement</th><th scope="col">Relationship</th><th scope="col">Rationale and limitations</th><th scope="col">Review</th></tr></thead>
          <tbody>{maps.length === 0 ? <tr><td colSpan={4} className="small mut">Not mapped to any profile requirement yet.</td></tr> : maps.map((m) => (
            <tr key={m.id}>
              <td><Link href={`/frameworks/profiles/${m.profile_id}`}>{m.profile} {m.edition}</Link> <b className="mono">{m.req_ref}</b></td>
              <td className="small">{m.relation}<div className="mut">{m.confidence} confidence · {m.origin}</div></td>
              <td className="small">{m.rationale}{m.limitations && <div className="mut">Limits: {m.limitations}</div>}</td>
              <td className="small"><Chip v={m.review} tone={REVIEW_TONE[m.review]} /><div className="mut">{m.review === "Awaiting review" ? `proposed by ${m.creator ?? "?"} ${m.created_at.slice(0, 10)}` : `${m.reviewer ?? "?"} ${(m.reviewed_at ?? "").slice(0, 10)}${m.review_note ? `: ${m.review_note}` : ""}`}</div>
                {u.is_admin && m.review === "Awaiting review" && <MappingReview id={m.id} back={back} label={`${c.ref} to ${m.req_ref}`} />}
                {u.is_admin && <form action={libControlAction}><Back to={back} /><Hidden name="op" value="unmap" /><Hidden name="mapping_id" value={m.id} /><button className="sm" aria-label={`Delete mapping to ${m.req_ref}`}>Delete</button></form>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
      {u.is_admin && (
        <div className="card">
          <h2>Map to a requirement</h2>
          <form method="get" className="row" style={{ gap: 8 }}>
            <label className="f">Profile edition<KeyedSelect name="p" defaultValue={pick?.id ?? ""}><option value="">Choose…</option>{profs.map((p) => <option key={p.id} value={p.id}>{p.title} {p.edition}</option>)}</KeyedSelect></label>
            <button className="sm auto">Choose</button>
          </form>
          {profs.length === 0 && <p className="small mut">Import a profile edition first, on <Link href="/frameworks/profiles">Framework profiles</Link>.</p>}
          {pick && (
            <form action={libControlAction}>
              <Back to={`${back}?p=${pick.id}`} /><Hidden name="op" value="map" /><Hidden name="control_id" value={c.id} /><Hidden name="profile_id" value={pick.id} />
              <div className="grid g3" style={{ gap: 10 }}>
                <Field label="Requirement"><KeyedSelect name="req_ref" required defaultValue=""><option value="" disabled>Choose…</option>{reqs.map((r) => <option key={r.ref} value={r.ref}>{r.ref} {r.title.slice(0, 80)}</option>)}</KeyedSelect></Field>
                <Field label="Relationship" hint="Full only when the control meets the whole requirement in its own scope"><KeyedSelect name="relation" defaultValue="Partial">{RELATIONS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
                <Field label="Confidence"><KeyedSelect name="confidence" defaultValue="Medium">{CONFIDENCE.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
              </div>
              <Field label="Rationale" hint="Why the control addresses the requirement"><textarea name="rationale" required rows={2} maxLength={4000} /></Field>
              <Field label="Limitations" hint="What it does not cover: scope, timing or assessment criteria (required unless Full)"><textarea name="limitations" rows={2} maxLength={4000} /></Field>
              <button className="pri">Propose mapping</button> <span className="small mut">Similar wording is not equivalence: say what differs. Someone else reviews it before it counts.</span>
            </form>
          )}
        </div>
      )}
      {u.is_admin && (
        <form action={libControlAction} className="card">
          <Back to={back} /><Hidden name="op" value="save" /><Hidden name="control_id" value={c.id} />
          <h2>Edit</h2>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Control ID"><input name="ref" required maxLength={40} defaultValue={c.ref} /></Field>
            <Field label="Title"><input name="title" required maxLength={300} defaultValue={c.title} /></Field>
            <Field label="Owner"><KeyedSelect name="owner_id" defaultValue={c.owner_id ?? ""}><option value="">None</option>{users.map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</KeyedSelect></Field>
            <Field label="Status"><KeyedSelect name="status" defaultValue={c.status}><option>Active</option><option>Retired</option></KeyedSelect></Field>
          </div>
          <Field label="Control statement"><textarea name="statement" rows={3} maxLength={8000} defaultValue={c.statement} /></Field>
          <button>Save</button>
        </form>
      )}
    </>
  );
}
