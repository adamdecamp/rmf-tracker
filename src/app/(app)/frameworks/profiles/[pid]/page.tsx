import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { profile, profiles, profileReqs, profileMappings, profileCoverage, editionDiff } from "@/lib/profiles";
import { profileAction, profileAssessmentAction } from "@/app/actions";
import { all } from "@/lib/db";
import { assessmentsFor, scoreOf, carrySources, ASSESS_TYPES } from "@/lib/profile-assess";
import { applicability } from "@/lib/applicability";
import { profileReferences } from "@/lib/map-suggest";
import { pairsFor } from "@/lib/crosswalks";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Framework profile" };
const TONE: Record<string, string> = { Full: "ok", Partial: "warn", Supporting: "", "Awaiting review": "warn", "Not mapped": "bad" };
const SHOW = ["all", "Full", "Partial", "Supporting", "Awaiting review", "Not mapped"] as const;

export default async function ProfilePage({ params, searchParams }: { params: Promise<{ pid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const p = profile(Number((await params).pid));
  if (!p) notFound();
  const reqs = profileReqs(p.id), maps = profileMappings(p.id), cov = profileCoverage(p.id), xref = profileReferences(p);
  const xw = new Map<string, string[]>();
  for (const x of pairsFor(p.id)) { const o = profile(x.other); for (const q of x.pairs) xw.set(q.mine, [...(xw.get(q.mine) ?? []), `${o?.title ?? "?"} ${o?.edition ?? ""} ${q.theirs}${q.relation !== "Related" ? ` (${q.relation.toLowerCase()})` : ""}`]); }
  const show = isOneOf(SHOW, sp.show) ? sp.show : "all";
  const back = `/frameworks/profiles/${p.id}`;
  const shown = reqs.filter((r) => show === "all" || cov.state.get(r.ref) === show);
  const assessments = assessmentsFor(u, p.id);
  // Systems this user may assess: all for an administrator, otherwise those where they are ISSM or SCA.
  const systems = all<{ id: number; name: string }>(u.is_admin ? "SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name"
    : "SELECT DISTINCT s.id, s.name FROM systems s JOIN effective_roles e ON e.system_id = s.id WHERE e.user_id = ? AND e.role IN ('ISSM','SCA') AND s.disposed_at IS NULL ORDER BY s.name", ...(u.is_admin ? [] : [u.id]));
  const others = profiles().filter((x) => x.family === p.family && x.id !== p.id);
  const prev = others.find((x) => x.imported_at <= p.imported_at && x.id !== p.id) ?? others[0] ?? null;
  const diff = prev ? editionDiff(profileReqs(prev.id), reqs) : null;
  const sources = [...carrySources(u, p.family, null), ...systems.flatMap((s) => carrySources(u, p.family, s.id))];
  return (
    <>
      <div className="head"><div><h1>{p.title} <span className="mut" style={{ fontWeight: 400 }}>{p.edition}</span></h1>
        <div className="sub">{p.kind} · {p.publisher || "Publisher not recorded"}{p.issuer && <> ({p.issuer})</>} · {p.last_reviewed ? `Last reviewed ${p.last_reviewed}` : "Not yet reviewed against its source"} · {p.content} · <Link href="/frameworks/profiles">All profiles</Link></div>{p.bench_product && <div className="sub">Benchmark for <b>{p.bench_product}</b>, version <b>{p.bench_version}</b>, profile <b>{p.bench_profile}</b></div>}</div></div>
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}>{cov.explain}</p>
        <p className="small mut" style={{ margin: "6px 0 0" }}>Imported {p.imported_at.slice(0, 10)}{p.importer ? ` by ${p.importer}` : ""} from <span className="mono">{p.file_name || "—"}</span>{p.file_sha256 && <> (SHA-256 <span className="mono">{p.file_sha256.slice(0, 16)}…</span>)</>}.{p.source ? ` Source: ${p.source}.` : ""}{p.license_note ? ` License: ${p.license_note}` : ""}</p>
      </div>
      {(() => { const ds = applicability(u).filter((d) => d.family === p.family); const n = (k: string) => ds.filter((d) => d.decision === k).length; return (
        <div className="card"><p className="small" style={{ margin: 0 }}><b>Applicability:</b> {ds.length ? `applies to ${n("Applies")}, does not apply to ${n("Does not apply")}, under review for ${n("Under review")} scope(s) you can see${ds.some((d) => d.decision === "Applies" && !d.assessments) ? `; ${ds.filter((d) => d.decision === "Applies" && !d.assessments).length} applicable with no assessment yet` : ""}.` : "no decision recorded."} <Link href={`/frameworks/profiles/applicability?family=${encodeURIComponent(p.family)}`}>Decisions</Link></p></div>); })()}
      {prev && diff && (
        <div className="card"><p className="small" style={{ margin: 0 }}>Compared with edition <Link href={`/frameworks/profiles/${prev.id}`}>{prev.edition}</Link>: {diff.added.length} requirement(s) added, {diff.removed.length} removed, {diff.changed.length} with changed text, {diff.same} unchanged. <Link href={`/frameworks/profiles/${p.id}/changes?from=${prev.id}`}>See the changes</Link>.</p></div>
      )}
      <div className="grid g4">
        <Kpi l="Full (accepted)" v={cov.full} h={`of ${cov.total} requirements`} />
        <Kpi l="Partial or supporting" v={cov.partial + cov.supporting} />
        <Kpi l="Awaiting review" v={cov.awaiting} h="Not counted until accepted" />
        <Kpi l="Not mapped" v={cov.unmapped} h={p.status === "Active" ? <Link href={`/control-library/suggestions?profile=${p.id}`}>Mapping suggestions</Link> : undefined} />
      </div>
      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Assessments against this edition</h2>
        {assessments.length === 0 ? <p className="small mut" style={{ padding: "0 16px 12px" }}>None yet.</p> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">Assessment</th><th scope="col">Scope</th><th scope="col">Type and dates</th><th scope="col">Readiness estimate</th><th scope="col">Status</th></tr></thead>
            <tbody>{assessments.map((a) => { const sc = scoreOf(a); return (
              <tr key={a.id}><td><Link href={`/frameworks/profiles/assessments/${a.id}`}>{a.name}</Link></td><td className="small">{a.system ?? "Organization"}</td>
                <td className="small">{a.type}<div className="mut">{a.as_of ? `as of ${a.as_of}` : a.period_start ? `${a.period_start} to ${a.period_end ?? "…"}` : "no dates"}</div></td>
                <td className="small">{sc.satisfied} of {sc.inScope} satisfied{sc.notAssessed ? `, ${sc.notAssessed} not assessed` : ""}</td>
                <td><Chip v={a.status} tone={a.status === "Completed" ? "ok" : ""} /></td></tr>); })}</tbody>
          </table></div>
        )}
        {p.status === "Active" && (u.is_admin || systems.length > 0) && (
          <form action={profileAssessmentAction} style={{ padding: "0 16px 16px" }}>
            <Back to={back} /><Hidden name="op" value="create" /><Hidden name="profile_id" value={p.id} />
            <h3>Start an assessment</h3>
            <div className="grid g3" style={{ gap: 10 }}>
              <Field label="Name"><input name="name" required maxLength={200} placeholder={`${p.title} ${p.edition} readiness`} /></Field>
              <Field label="Scope"><KeyedSelect name="system_id" defaultValue={u.is_admin ? "" : String(systems[0]?.id ?? "")}>{!!u.is_admin && <option value="">Organization</option>}{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></Field>
              <Field label="Type" hint="SOC 2 Type 1 is as of a date; Type 2 covers a period"><KeyedSelect name="type" defaultValue="Internal readiness">{ASSESS_TYPES.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></Field>
              <Field label="As of"><input type="date" name="as_of" /></Field>
              <Field label="Period start"><input type="date" name="period_start" /></Field>
              <Field label="Period end"><input type="date" name="period_end" /></Field>
              <Field label="Assessor or audit firm"><input name="assessor" maxLength={200} /></Field>
              <Field label="Start from an earlier assessment" hint="Earlier results show as a reference only; every requirement starts Not assessed"><KeyedSelect name="carry_from" defaultValue=""><option value="">No, start empty</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.edition}, {s.system ?? "Organization"})</option>)}</KeyedSelect></Field>
            </div>
            <button className="pri">Start assessment</button>
          </form>
        )}
        {p.status === "Active" && systems.length > 1 && (
          <details style={{ padding: "0 16px 16px" }}>
            <summary className="small"><b>Start it for several systems at once</b></summary>
            <form action={profileAssessmentAction}>
              <Back to={back} /><Hidden name="op" value="create-many" /><Hidden name="profile_id" value={p.id} />
              <div className="grid g3" style={{ gap: 10 }}>
                <Field label="Name" hint="{system} is replaced by each system's name"><input name="name" required maxLength={200} defaultValue={`${p.title} ${p.edition}: {system}`} /></Field>
                <Field label="Type"><KeyedSelect name="type" defaultValue="Internal readiness">{ASSESS_TYPES.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></Field>
                <Field label="As of"><input type="date" name="as_of" /></Field>
                <Field label="Period start"><input type="date" name="period_start" /></Field>
                <Field label="Period end"><input type="date" name="period_end" /></Field>
                <Field label="Assessor or audit firm"><input name="assessor" maxLength={200} /></Field>
              </div>
              <fieldset className="small" style={{ margin: "8px 0" }}><legend>Systems</legend>
                <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>{systems.map((s) => <label key={s.id} className="row" style={{ gap: 4 }}><input type="checkbox" name="system_ids" value={s.id} /> {s.name}</label>)}</div>
              </fieldset>
              <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="carry_latest" defaultChecked /> Start each from that system&apos;s latest completed assessment of this profile, if any (earlier results as a reference only)</label>
              <button className="pri" style={{ marginTop: 8 }}>Start assessments</button>
              <span className="small mut"> Each is started separately with the usual checks; a system where the profile is recorded as not applying is refused and named.</span>
            </form>
          </details>
        )}
      </div>
      {xref && <p className="small mut" style={{ margin: 0 }}>{xref.kind === "listed" ? "Each Subcategory shows the informative references in " : "Requirements listed by CSF 2.0 Subcategories in "}{xref.label} (bundled; identifiers only). {xref.caveat} Mapping suggestions use them to carry accepted mappings across profiles; nothing is mapped automatically. <a href={`/api/profiles/${p.id}/references/csv`}>Download as CSV</a></p>}
      <nav className="row small" aria-label="Filter requirements" style={{ gap: 10 }}>{SHOW.map((k) => <Link key={k} className={`btn sm ${k === show ? "on" : ""}`} aria-current={k === show ? "page" : undefined} href={k === "all" ? back : `${back}?show=${encodeURIComponent(k)}`}>{k === "all" ? "All" : k}</Link>)}</nav>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Requirement</th><th scope="col">Mapping</th><th scope="col">Library controls</th></tr></thead>
        <tbody>{shown.map((r) => { const ms = maps.filter((m) => m.req_ref === r.ref), st = cov.state.get(r.ref); return (
          <tr key={r.id} className={r.kind === "Domain" ? "dim" : undefined}>
            <td style={{ paddingLeft: r.parent_ref ? 24 : undefined }}><b className="mono">{r.ref}</b> {r.title}<div className="small mut">{r.kind}</div>{r.text && <div className="small">{r.text.length > 400 ? r.text.slice(0, 400) + "…" : r.text}</div>}
              {xw.get(r.ref) && <div className="small mut">Crosswalked to {xw.get(r.ref)!.slice(0, 6).join("; ")}{xw.get(r.ref)!.length > 6 ? ` and ${xw.get(r.ref)!.length - 6} more` : ""}</div>}
              {xref?.by.get(r.ref) && <details className="small"><summary className="mut">{xref.kind === "listed" ? `Informative references (${xref.by.get(r.ref)!.reduce((n, g) => n + g.refs.length, 0)})` : `Listed by ${xref.by.get(r.ref)![0].refs.length} CSF 2.0 Subcategor${xref.by.get(r.ref)![0].refs.length === 1 ? "y" : "ies"}`}</summary>
                {xref.by.get(r.ref)!.map((g) => <div key={g.source}><b>{g.source}:</b> {g.refs.join("; ")}</div>)}</details>}</td>
            <td>{st ? <Chip v={st} tone={TONE[st]} /> : <span className="small mut">Not assessed (heading)</span>}</td>
            <td className="small">{ms.length ? ms.map((m) => <div key={m.id}><Link href={`/control-library/${m.control_id}`}>{m.control_ref}</Link> {m.relation} · {m.review}{m.limitations && <span className="mut"> · limits: {m.limitations.slice(0, 120)}</span>}</div>) : <span className="mut">—</span>}</td>
          </tr>); })}</tbody>
      </table></div></div>
      {!!u.is_admin && (
        <div className="card row" style={{ gap: 12 }}>
          <form action={profileAction} className="row" style={{ gap: 8 }}><Back to={back} /><Hidden name="op" value="status" /><Hidden name="profile_id" value={p.id} />
            <label className="f">Status<KeyedSelect name="status" defaultValue={p.status}><option>Active</option><option>Superseded</option><option>Withdrawn</option></KeyedSelect></label><button className="sm">Save status</button></form>
          <form action={profileAction} className="row" style={{ gap: 8 }}><Back to={back} /><Hidden name="op" value="reviewed" /><Hidden name="profile_id" value={p.id} />
            <label className="f">Last reviewed against the source<input type="date" name="last_reviewed" defaultValue={p.last_reviewed ?? ""} /></label><button className="sm">Save date</button></form>
          <form action={profileAction}><Back to={back} /><Hidden name="op" value="delete" /><Hidden name="profile_id" value={p.id} /><button className="sm danger" aria-label={`Delete ${p.title} ${p.edition}`}>Delete this edition</button></form>
          <span className="small mut">An edition with mappings can't be deleted: mark it superseded or withdrawn so its history stays.</span>
        </div>
      )}
    </>
  );
}
