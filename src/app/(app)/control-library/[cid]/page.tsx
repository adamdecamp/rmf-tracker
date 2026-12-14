import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { libControl, controlMappings, profiles, profileReqs, assessable, RELATIONS, CONFIDENCE } from "@/lib/profiles";
import { libControlAction, libEvidenceAction } from "@/app/actions";
import { controlEvidence, stateOf, EVIDENCE_KINDS } from "@/lib/lib-evidence";
import { EvidenceReview } from "@/components/EvidenceReview";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";
import { MappingReview } from "@/components/MappingReview";
import { linksForControl, suggestedFindings, STALE_DAYS } from "@/lib/lib-findings";
import { SEV_TONE } from "@/components/IntegNav";
import { csfForCited } from "@/lib/map-suggest";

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
  const users = all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 OR id = ? ORDER BY display_name", c.owner_id ?? 0);
  const back = `/control-library/${c.id}`;
  const evidence = controlEvidence(u, c.id);
  const links = linksForControl(u, c.id), sugg = u.is_admin ? suggestedFindings(u, c.id) : [];
  const canAdd = u.is_admin || c.owner_id === u.id;
  const evSystems = canAdd ? all<{ id: number; name: string }>(u.is_admin ? "SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name" : "SELECT DISTINCT s.id, s.name FROM systems s JOIN effective_roles e ON e.system_id = s.id WHERE e.user_id = ? AND s.disposed_at IS NULL ORDER BY s.name", ...(u.is_admin ? [] : [u.id])) : [];
  const evSystem = evSystems.find((x) => x.id === Number(sp.es)) ?? null;
  const evArts = evSystem ? all<{ id: number; title: string }>("SELECT id, title FROM artifacts WHERE system_id = ? AND superseded_at IS NULL ORDER BY uploaded_at DESC LIMIT 200", evSystem.id) : [];
  return (
    <>
      <div className="head"><div><h1><span className="mono">{c.ref}</span> {c.title}</h1><div className="sub"><Link href="/control-library">Control library</Link> · owner {c.owner ?? "none"} · <Chip v={c.status} tone={c.status === "Active" ? "ok" : ""} /></div></div></div>
      <Flash sp={sp} />
      {c.statement && <div className="card"><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{c.statement}</p></div>}
      {(() => { const csf = csfForCited(`${c.title} ${c.statement}`); return csf.length > 0 && (
        <details className="card small"><summary><b>NIST CSF 2.0 Subcategories</b> whose informative references include the SP 800-53 controls this control cites ({csf.length})</summary>
          <p className="mut" style={{ margin: "6px 0" }}>From NIST&apos;s CSF 2.0 informative references (bundled). A reference relates the documents; it is not a mapping. Mapping suggestions offer these for review.</p>
          <div>{csf.map((x) => <span key={x.sub} style={{ marginRight: 12, display: "inline-block" }}><b className="mono">{x.sub}</b> <span className="mut">via {x.via.join(", ")}</span></span>)}</div>
        </details>); })()}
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
                {!!u.is_admin && m.review === "Awaiting review" && <MappingReview id={m.id} back={back} label={`${c.ref} to ${m.req_ref}`} />}
                {!!u.is_admin && <form action={libControlAction}><Back to={back} /><Hidden name="op" value="unmap" /><Hidden name="mapping_id" value={m.id} /><button className="sm" aria-label={`Delete mapping to ${m.req_ref}`}>Delete</button></form>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Tool findings <span className="small mut" style={{ fontWeight: 400 }}>{links.summary.text}</span></h2>
        <p className="small mut" style={{ padding: "0 16px" }}>Findings from connected tools that bear on this control, with their live status. Assessors of mapped requirements see them as context. An open finding is a reason to look; no findings is not evidence that a requirement is met. &quot;Not reported&quot; means no source has seen it for over {STALE_DAYS} days.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Finding</th><th scope="col">Status</th><th scope="col">Last reported</th>{!!u.is_admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{links.rows.length === 0 ? <tr><td colSpan={u.is_admin ? 4 : 3} className="small mut">None linked{links.partial ? " on systems you can see" : ""}.</td></tr> : links.rows.map((l) => (
            <tr key={l.id}>
              <td><Link href={`/integrations/findings/${l.finding_id}`}>{l.title}</Link><div className="small mut">#{l.finding_id} · {l.type}{l.system ? ` · ${l.system}` : ""}{l.asset ? ` · ${l.asset}` : ""}{l.note ? ` · ${l.note}` : ""}</div></td>
              <td className="small"><Chip v={l.status} />{l.severity && <> <Chip v={l.severity} tone={SEV_TONE[l.severity as keyof typeof SEV_TONE]} /></>}</td>
              <td className="small nowrap">{(l.last_seen ?? l.first_seen).slice(0, 10)}{l.fresh === "Stale" && <div style={{ color: "var(--warn)" }}>Not reported</div>}</td>
              {!!u.is_admin && <td><form action={libControlAction}><Back to={back} /><Hidden name="op" value="unlink-finding" /><Hidden name="control_id" value={c.id} /><Hidden name="link_id" value={l.id} /><button className="sm" aria-label={`Unlink finding ${l.finding_id}`}>Unlink</button></form></td>}
            </tr>))}</tbody>
        </table></div>
        {links.partial && links.rows.length > 0 && <p className="small mut" style={{ padding: "0 16px" }}>Only findings on systems you can see are listed.</p>}
        {!!u.is_admin && (
          <div style={{ padding: "0 16px 16px" }}>
            {sugg.length > 0 && <>
              <h3>Suggested from the SP 800-53 controls this control cites</h3>
              <ul className="small" style={{ paddingLeft: 0, listStyle: "none" }}>{sugg.map((s) => (
                <li key={s.id} className="row" style={{ gap: 8, marginBottom: 4 }}>
                  <form action={libControlAction}><Back to={back} /><Hidden name="op" value="link-finding" /><Hidden name="control_id" value={c.id} /><Hidden name="finding_id" value={s.id} /><Hidden name="note" value={`Suggested: the source names ${s.via.join(", ")}`} /><button className="sm" aria-label={`Link finding ${s.id}`}>Link</button></form>
                  <span><Link href={`/integrations/findings/${s.id}`}>{s.title}</Link> <span className="mut">#{s.id} · {s.status}{s.severity ? ` · ${s.severity}` : ""}{s.system ? ` · ${s.system}` : ""} · source names {s.via.join(", ")}</span></span>
                </li>))}</ul>
            </>}
            <form action={libControlAction} className="row" style={{ gap: 8 }}>
              <Back to={back} /><Hidden name="op" value="link-finding" /><Hidden name="control_id" value={c.id} />
              <label className="f">Finding number<input type="number" name="finding_id" min={1} required /></label>
              <label className="f" style={{ flex: 1 }}>Why it bears on this control<input name="note" maxLength={1000} /></label>
              <button className="sm auto">Link finding</button>
            </form>
          </div>
        )}
      </div>
      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Evidence</h2>
        <p className="small mut" style={{ padding: "0 16px" }}>Evidence is reused through this control's accepted mappings. Each assessment still decides whether it fits that requirement's scope and period.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Evidence</th><th scope="col">Collected and valid</th><th scope="col">Review</th></tr></thead>
          <tbody>{evidence.length === 0 ? <tr><td colSpan={3} className="small mut">No evidence yet.</td></tr> : evidence.map((e) => { const st = stateOf(e); return (
            <tr key={e.id} className={st === "Rejected" ? "dim" : undefined}>
              <td>{e.title}<div className="small mut">{e.kind}{e.source_product ? ` · from ${e.source_product}` : ""}{e.system ? ` · ${e.system}` : ""}{e.reference ? ` · ${e.reference}` : ""}</div>{e.artifact && <div className="small"><a href={`/api/artifacts/${e.artifact_id}`}>{e.artifact}</a></div>}</td>
              <td className="small">{e.collected_on ?? "no date"}{e.valid_until ? ` to ${e.valid_until}` : ""}<div><Chip v={st} tone={st === "Current" ? "ok" : st === "Rejected" ? "" : "warn"} /></div></td>
              <td className="small">{e.review}{e.reviewer ? ` by ${e.reviewer} ${(e.reviewed_at ?? "").slice(0, 10)}` : ` · added by ${e.adder ?? "?"}`}{e.review_note && <div className="mut">{e.review_note}</div>}
                {!!u.is_admin && e.review === "Awaiting review" && <EvidenceReview id={e.id} back={back} label={e.title} />}
                {canAdd && <form action={libEvidenceAction}><Back to={back} /><Hidden name="op" value="delete" /><Hidden name="evidence_id" value={e.id} /><button className="sm" aria-label={`Remove evidence ${e.title}`}>Remove</button></form>}</td>
            </tr>); })}</tbody>
        </table></div>
        {canAdd && (
          <div style={{ padding: "0 16px 16px" }}>
            <h3>Add evidence</h3>
            <form method="get" className="row" style={{ gap: 8 }}>
              <label className="f">About one system (optional, to link one of its artifacts)<KeyedSelect name="es" defaultValue={evSystem?.id ?? ""}><option value="">Organization-wide</option>{evSystems.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>
              <button className="sm auto">Choose</button>
            </form>
            <form action={libEvidenceAction}>
              <Back to={evSystem ? `${back}?es=${evSystem.id}` : back} /><Hidden name="op" value="add" /><Hidden name="control_id" value={c.id} />{evSystem && <Hidden name="system_id" value={evSystem.id} />}
              <div className="grid g3" style={{ gap: 10 }}>
                <Field label="Kind"><KeyedSelect name="kind" defaultValue="Policy">{EVIDENCE_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></Field>
                <Field label="Title"><input name="title" required maxLength={300} /></Field>
                <Field label="Reference" hint="Document number, ticket, report or location"><input name="reference" maxLength={500} /></Field>
                <Field label="Collected"><input type="date" name="collected_on" /></Field>
                <Field label="Valid until" hint="When it goes stale"><input type="date" name="valid_until" /></Field>
                <Field label="Source product" hint="For tool output: the product and connector"><input name="source_product" maxLength={200} /></Field>
                {evSystem && <Field label="Artifact"><KeyedSelect name="artifact_id" defaultValue=""><option value="">None</option>{evArts.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</KeyedSelect></Field>}
              </div>
              <button className="pri">Add evidence</button> <span className="small mut">Someone other than you accepts it before it is used.</span>
            </form>
          </div>
        )}
      </div>
      {!!u.is_admin && (
        <div className="card">
          <h2>Map to a requirement</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Or see <Link href={`/control-library/suggestions?control=${c.id}${pick ? `&profile=${pick.id}` : ""}`}>suggested requirements for this control</Link>, from earlier editions and shared wording.</p>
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
      {!!u.is_admin && (
        <form action={libControlAction} className="card">
          <Back to={back} /><Hidden name="op" value="save" /><Hidden name="control_id" value={c.id} />
          <h2>Edit</h2>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Control ID"><input name="ref" required maxLength={40} defaultValue={c.ref} /></Field>
            <Field label="Title"><input name="title" required maxLength={300} defaultValue={c.title} /></Field>
            <PeopleList id="owners" people={users} /><Field label="Owner"><PersonPicker name="owner_id" people={users} list="owners" value={c.owner_id} empty="None" /></Field>
            <Field label="Status"><KeyedSelect name="status" defaultValue={c.status}><option>Active</option><option>Retired</option></KeyedSelect></Field>
          </div>
          <Field label="Control statement"><textarea name="statement" rows={3} maxLength={8000} defaultValue={c.statement} /></Field>
          <button>Save</button>
        </form>
      )}
    </>
  );
}
