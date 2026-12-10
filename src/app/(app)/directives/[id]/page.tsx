import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { visibleSystems } from "@/lib/portfolio";
import {
  getDirective, responsesFor, directiveSummary, responseState, reportState, canManageDirectives, canAssign, canRespond, packageCandidates,
  RESPONSES, NEEDS_NOTE, DONE, NOT_MET,
} from "@/lib/directives";
import { directiveAction } from "@/app/actions";
import { DirectiveForm } from "@/components/DirectiveForm";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  // Only for a signed-in user: the page itself sends anyone else to sign in.
  const d = (await currentUser()) ? getDirective(Number((await params).id)) : undefined;
  return { title: d ? `${d.number} · Security directives` : "Security directive" };
}

const PAGE = 100;

export default async function DirectivePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const id = Number((await params).id);
  const d = getDirective(id);
  if (!d) notFound();
  const today = new Date().toISOString().slice(0, 10);
  const back = `/directives/${id}`;
  const { rows, hidden } = responsesFor(u, id);
  const sum = directiveSummary(d, rows, today);
  const manage = canManageDirectives(u);
  const open = d.status !== "Closed";
  const assigned = new Set(all<{ system_id: number }>("SELECT system_id FROM directive_systems WHERE directive_id = ?", id).map((r) => r.system_id));
  const addable = open ? visibleSystems(u).filter((s) => !s.disposed_at && !assigned.has(s.id) && canAssign(u, s.id)) : [];
  const cand = d.pkg_query ? packageCandidates(u, d) : null;
  // What the package search found on each system, shown beside its response.
  const found = new Map<number, string[]>();
  for (const h of cand?.search.hits ?? []) found.set(h.system_id, [...(found.get(h.system_id) ?? []), `${h.name} ${h.version || "(no version)"}${cand!.ranged ? (h.affected === true ? " (in range)" : h.affected === null ? " (version unknown)" : "") : ""}`]);
  const pre = new Set([...(cand?.affected ?? []), ...(cand?.unknown ?? [])]);
  const respond = Number(sp.respond) || null;
  const editing = respond ? rows.find((r) => r.system_id === respond && canRespond(u, r.system_id)) : undefined;
  const arts = editing ? artifactChoices(editing.system_id, [editing.artifact_id]) : [];
  const mine = open ? rows.filter((r) => canRespond(u, r.system_id)) : [];
  // The systems table is paged (a directive can reach hundreds of systems) and can show only those still to do.
  const show = sp.show === "open" ? "open" : "all";
  const listed = show === "open" ? rows.filter((r) => !DONE.has(r.status)) : rows;
  const pages = Math.max(1, Math.ceil(listed.length / PAGE)), pg = Math.min(Math.max(1, Math.floor(Number(sp.page) || 1)), pages);
  const shown = listed.slice((pg - 1) * PAGE, pg * PAGE);
  const at = (p: number, s: string = show) => { const q = new URLSearchParams(); if (s !== "all") q.set("show", s); if (p > 1) q.set("page", String(p)); const t = q.toString(); return `${back}${t ? `?${t}` : ""}`; };
  const rowBack = at(pg);
  const pkgHref = d.pkg_query ? `/packages?${new URLSearchParams({ q: d.pkg_query, versions: d.pkg_versions })}` : null;
  const rep = reportState(d, today);
  const reporter = d.reported_on ? all<{ display_name: string }>("SELECT display_name FROM users WHERE id = (SELECT reported_by FROM directives WHERE id = ?)", id)[0]?.display_name : null;
  const red = (n: number, tone = "bad") => <span style={{ color: n ? `var(--${tone})` : undefined }}>{n}</span>;
  return (
    <>
      <Flash sp={sp} />
      {open && d.closed_above_at && <div className="note small" role="status"><b>Closed by {d.received_from || "the organization above"} on {d.closed_above_at}</b>{d.closed_above_note ? <>: {d.closed_above_note.replace(/[.\s]+$/, "")}.</> : "."} It stays open here until someone closes it: once your systems are done, or now if it was rescinded or superseded.</div>}
      <div className="small"><Link href="/directives">Security directives</Link> ›</div>
      <div className="head">
        <div>
          <h1>{d.number} <Chip v={d.kind} />{!open && <> <Chip v="Closed" /></>}</h1>
          <div className="sub">{d.title}{d.issuer && ` · issued by ${d.issuer}`}{d.issued_on && ` on ${d.issued_on}`}</div>
        </div>
        {manage && !sp.edit && <div className="actions"><Link className="btn sm" href={`${back}?edit=1`} aria-label={`Edit ${d.number}`}>Edit</Link></div>}
      </div>
      {manage && sp.edit && <DirectiveForm key={d.id} d={d} back={back} />}

      <div className="grid g4">
        <Kpi l="Comply by" v={d.comply_due ?? "—"} h={[d.ack_due && `acknowledge by ${d.ack_due}`, d.report_due && `report by ${d.report_due}`].filter(Boolean).join(" · ") || "No other dates"} />
        <Kpi l="Systems done" v={sum.pct === null ? "—" : `${sum.done} of ${sum.systems}`} h={sum.pct === null ? "No systems yet" : `${sum.pct}%: compliant, mitigated or not applicable`} />
        <Kpi l="Overdue or not acknowledged" v={red(sum.overdue + sum.notAcknowledged)} h={`${sum.overdue} overdue · ${sum.notAcknowledged} not acknowledged · ${sum.dueSoon} due within a week`} />
        <Kpi l="Reported not met" v={red(sum.notMet)} h="The degree of noncompliance was reported to the issuer" />
      </div>

      <div className="card">
        <h2>Required actions</h2>
        {d.actions ? <p style={{ whiteSpace: "pre-wrap", marginTop: 0 }}>{d.actions}</p> : <p className="mut" style={{ marginTop: 0 }}>Not recorded.</p>}
        <p className="small" style={{ marginBottom: 0 }}>
          <b>Where the order is kept:</b> {d.reference || <span className="mut">not recorded</span>}. <b>Related controls:</b> {d.controls || <span className="mut">none given (POA&amp;M items use SI-5)</span>}.
          {pkgHref && <> <b>Package:</b> <Link href={pkgHref}>{d.pkg_query}{d.pkg_versions && `, ${d.pkg_versions}`}</Link>.</>}
        </p>
        {d.received_from && <p className="small" style={{ marginBottom: 0 }}><b>Received from {d.received_from}</b>{d.received_at ? `, last changed by them ${d.received_at.slice(0, 10)}` : ""}: pulled daily from their RAMP with the targets, so their changes to the order&apos;s details reach this page on their own; the systems and responses here stay yours.</p>}
        {manage && open && <p className="small" style={{ marginBottom: 0 }}>{d.passed_on_at && <><b>Passed on</b> {d.passed_on_at.slice(0, 10)}. </>}<a href={`/api/directives/pass-on?id=${id}`}>{d.passed_on_at ? "Pass it on again" : "Pass it on to the organizations below"}</a> (or <a href={`/api/directives/pass-on?id=${id}&as=csv`}>as CSV</a>): a file their RAMP imports on its Security directives page; on connected networks their daily pull brings it. Their posture reports then show where their systems stand on it, under Reported directives.</p>}
        {!open && <p className="small" style={{ marginBottom: 0 }}><b>Closed{d.closed_at ? ` ${d.closed_at.slice(0, 10)}` : ""}:</b> {d.closed_note}</p>}
      </div>

      {(d.report_due || d.reported_on) && (
        <div className="card" id="report">
          <h2>Compliance report to the issuer {rep && <Chip v={rep.state} tone={rep.tone || "info"} />}</h2>
          <p className="small" style={{ marginTop: 0 }}>
            {d.reported_on ? <>Sent {d.reported_on}{reporter ? ` by ${reporter}` : ""}{d.report_ref ? `: ${d.report_ref}` : ""}.</> : <>Due to {d.issuer || "the issuer"} by {d.report_due}. The compliance status export lists each system&apos;s response, including the degree of noncompliance for any system not met.</>}
            {" "}<a href={`/api/directives/csv?id=${id}`}>Export the compliance status (CSV)</a>
          </p>
          {manage && (
            <form action={directiveAction} className="row">
              <Back to={`${back}#report`} /><Hidden name="op" value="report" /><Hidden name="directive_id" value={id} />
              <Field label="Sent on" hint="Clear it to undo"><input type="date" name="reported_on" max={today} defaultValue={d.reported_on ?? today} /></Field>
              <Field label="Reference" hint="Where it went, such as the ticket or message"><input name="report_ref" maxLength={300} defaultValue={d.report_ref} /></Field>
              <button className="auto" style={{ marginBottom: 10 }} aria-label={`Save the compliance report for ${d.number}`}>Save</button>
            </form>
          )}
        </div>
      )}

      {editing && (
        <form key={editing.system_id} action={directiveAction} className="card" id="respond">
          <Back to={`${back}?respond=${editing.system_id}#respond`} /><Hidden name="op" value="respond" /><Hidden name="directive_id" value={id} /><Hidden name="system_id" value={editing.system_id} />
          <h2>Response for {editing.system}</h2>
          <div className="grid g4" style={{ gap: 10 }}>
            <Field label="Response"><KeyedSelect name="status" defaultValue={editing.status}>{RESPONSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
            <Field label="Acknowledged" hint="Today, if left blank once work is recorded"><input type="date" name="acknowledged_on" max={today} defaultValue={editing.acknowledged_on ?? ""} /></Field>
            <Field label="Completed" hint="For compliant, mitigated or not applicable; today if blank"><input type="date" name="completed_on" max={today} defaultValue={editing.completed_on ?? ""} /></Field>
            <Field label="Extension granted to" hint="The later date the issuer approved"><input type="date" name="extension_to" defaultValue={editing.extension_to ?? ""} /></Field>
          </div>
          <Field label="Notes" hint={`Required for ${Object.entries(NEEDS_NOTE).map(([k, v]) => `${k.toLowerCase()} (${v})`).join(", ")}.`}><textarea name="notes" rows={3} maxLength={4000} defaultValue={editing.notes} /></Field>
          <Field label="Evidence" hint="Proof of compliance or the report to the issuer; upload it on the system's Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue={editing.artifact_id ?? ""}><option value="">None</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></Field>
          <div className="actions"><button className="pri">Save response</button><Link className="btn" href={`${back}#s${editing.system_id}`}>Cancel</Link></div>
        </form>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Systems <span className="small mut" style={{ fontWeight: 400 }}>{rows.length}</span></h2>
          {rows.length > 0 && <a className="btn sm" href={`/api/directives/csv?id=${id}`}>Export (CSV)</a>}
        </div>
        {rows.length > PAGE && (
          <p className="small" style={{ padding: "0 16px" }}>
            {show === "open" ? <><b>Still to do</b> · <Link href={at(1, "all")}>All systems</Link></> : <><b>All systems</b> · <Link href={at(1, "open")}>Still to do</Link></>}
            {" · "}{listed.length ? `${(pg - 1) * PAGE + 1}–${(pg - 1) * PAGE + shown.length} of ${listed.length}` : "none"}
            {pages > 1 && <>{" · "}{pg > 1 && <Link href={at(pg - 1)}>Previous</Link>}{pg > 1 && pg < pages && " · "}{pg < pages && <Link href={at(pg + 1)}>Next</Link>}{` (page ${pg} of ${pages})`}</>}
          </p>
        )}
        {rows.length ? (
          <div className="tw"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Response</th><th scope="col">Where it stands</th><th scope="col">Evidence and POA&amp;M</th><th scope="col">Notes</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{shown.map((r) => {
              const k = responseState(d, r, today);
              return (
                <tr key={r.system_id} id={`s${r.system_id}`}>
                  <td><Link href={`/systems/${r.system_id}`}>{r.system}</Link>{found.get(r.system_id) && <div className="small mut">{[...new Set(found.get(r.system_id))].slice(0, 4).join("; ")}</div>}</td>
                  <td className="small"><Chip v={r.status} tone={DONE.has(r.status) ? "ok" : r.status === NOT_MET ? "bad" : "info"} />{r.acknowledged_on && <div className="mut">acknowledged {r.acknowledged_on}</div>}{r.completed_on && <div className="mut">completed {r.completed_on}</div>}</td>
                  <td className="small"><Chip v={k.state} tone={k.tone || "info"} />{k.due && <div className="mut">{k.state === "Not acknowledged" ? "acknowledge by" : "due"} {k.due}{r.extension_to && k.state !== "Not acknowledged" ? " (extended)" : ""}</div>}</td>
                  <td className="small">{r.artifact_id && r.artifact_title && <div><a href={`/api/artifacts/${r.artifact_id}`}>{r.artifact_title}</a></div>}{r.poam_id ? <div><Link href={`/systems/${r.system_id}/poam/${r.poam_id}`}>POA&amp;M #{r.poam_id}</Link></div> : null}{!r.artifact_title && !r.poam_id && <span className="mut">—</span>}</td>
                  <td className="small" style={{ maxWidth: 320, whiteSpace: "pre-wrap" }}>{r.notes || <span className="mut">—</span>}{r.updated_by_name && <div className="mut" style={{ whiteSpace: "normal" }}>{r.updated_by_name}, {r.updated_at.slice(0, 10)}</div>}</td>
                  <td className="nowrap">
                    {canRespond(u, r.system_id) && <Link className="btn sm" href={`${back}?respond=${r.system_id}#respond`} aria-label={`Record the response for ${r.system}`}>Respond</Link>}{" "}
                    {canRespond(u, r.system_id) && !r.poam_id && !DONE.has(r.status) && <form action={directiveAction} className="inline"><Back to={rowBack} /><Hidden name="op" value="poam" /><Hidden name="directive_id" value={id} /><Hidden name="system_id" value={r.system_id} /><button className="sm" aria-label={`Open a POA&M item for ${r.system}`}>POA&amp;M item</button></form>}{" "}
                    {open && canAssign(u, r.system_id) && <form action={directiveAction} className="inline"><Back to={rowBack} /><Hidden name="op" value="unassign" /><Hidden name="directive_id" value={id} /><Hidden name="system_id" value={r.system_id} /><button className="sm danger" aria-label={`Remove ${r.system} from this directive`}>Remove</button></form>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <div className="empty">No systems yet.{open && addable.length ? " Add the systems it applies to below." : ""}</div>}
        {hidden > 0 && <p className="small mut" style={{ padding: "0 16px 10px" }}>{hidden} more system(s) you don&apos;t have a role on are on this directive.</p>}
      </div>

      {mine.length > 1 && (
        <form key={rows.map((r) => `${r.system_id}:${r.status}`).join(",")} action={directiveAction} className="card" id="respond-many">
          <Back to={`${back}#respond-many`} /><Hidden name="op" value="respond-many" /><Hidden name="directive_id" value={id} />
          <h2>Respond for several systems</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Record the same response for each system ticked. A blank field keeps each system&apos;s own value, and each keeps its own evidence. If one system&apos;s response would be refused, none is saved.</p>
          <fieldset style={{ border: 0, padding: 0, margin: "0 0 8px" }}>
            <legend className="small mut">Systems you can respond for</legend>
            <div className="grid g3" style={{ gap: 2 }}>{mine.map((r) => <label key={r.system_id} className="chk"><input type="checkbox" name="sys" value={r.system_id} /> {r.system} <span className="mut">· {r.status}</span></label>)}</div>
          </fieldset>
          <div className="grid g4" style={{ gap: 10 }}>
            <Field label="Response"><KeyedSelect name="status" defaultValue="Compliant">{RESPONSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
            <Field label="Acknowledged" hint="Blank keeps each system's date, or today"><input type="date" name="acknowledged_on" max={today} /></Field>
            <Field label="Completed" hint="Blank keeps each system's date, or today"><input type="date" name="completed_on" max={today} /></Field>
            <Field label="Extension granted to" hint="Blank keeps each system's own"><input type="date" name="extension_to" /></Field>
          </div>
          <Field label="Notes" hint="Blank keeps each system's notes"><textarea name="notes" rows={2} maxLength={4000} /></Field>
          <div className="actions"><button className="pri">Save for the systems ticked</button></div>
        </form>
      )}

      {addable.length > 0 && (
        <form key={[...assigned].join(",")} action={directiveAction} className="card">
          <Back to={back} /><Hidden name="op" value="assign" /><Hidden name="directive_id" value={id} />
          <h2>Add systems</h2>
          {cand && <p className="small" style={{ marginTop: 0 }}>The package search finds {cand.affected.length} system(s) {cand.ranged ? "in the affected range" : "that have it"}{cand.unknown.length ? ` and ${cand.unknown.length} with a version to check` : ""} among those you can see; they are ticked. {pkgHref && <Link href={pkgHref}>See the search</Link>}</p>}
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="small mut">Systems you can add (you are their owner or ISSM{u.is_admin ? ", or an administrator" : ""})</legend>
            <div className="grid g3" style={{ gap: 2 }}>{addable.map((s) => (
              <label key={s.id} className="chk"><input type="checkbox" name="sys" value={s.id} defaultChecked={pre.has(s.id)} /> {s.name}{s.acronym ? ` (${s.acronym})` : ""}{cand?.affected.includes(s.id) ? <span className="mut"> · {cand.ranged ? "affected" : "has it"}</span> : cand?.unknown.includes(s.id) ? <span className="mut"> · version to check</span> : null}</label>
            ))}</div>
          </fieldset>
          <div className="actions" style={{ marginTop: 8 }}><button className="pri">Add the systems ticked</button>{addable.length > 1 && <button name="all" value="1">Add all {addable.length} systems you can add</button>}</div>
        </form>
      )}

      {manage && (
        <div className="card" id="close">
          <h2>{open ? "Close the directive" : "Reopen the directive"}</h2>
          <form action={directiveAction}>
            <Back to={back} /><Hidden name="op" value={open ? "close" : "reopen"} /><Hidden name="directive_id" value={id} />
            {open && <Field label="Why it is closed" hint="Finished, rescinded, or superseded by another order. Responses still open stop counting as overdue."><textarea name="closed_note" rows={2} maxLength={2000} required defaultValue={d.closed_above_at ? `Closed by ${d.received_from || "the organization above"} on ${d.closed_above_at}${d.closed_above_note ? `: ${d.closed_above_note}` : "."}` : undefined} /></Field>}
            <button aria-label={`${open ? "Close" : "Reopen"} ${d.number}`}>{open ? "Close" : "Reopen"}</button>
          </form>
          {!!u.is_admin && (
            <form action={directiveAction} className="actions" style={{ marginTop: 12 }}>
              <Back to={back} /><Hidden name="op" value="delete" /><Hidden name="directive_id" value={id} />
              <label className="chk"><input type="checkbox" name="confirm" /> Delete this directive and every system&apos;s response to it (POA&amp;M items stay)</label>
              <button className="sm danger" aria-label={`Delete ${d.number}`}>Delete</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
