import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { everyonesTraining, historyOf, worst, audienceOf, audienceText, KINDS, AUDIENCES, DEFAULT_MONTHS, STATUS_TONE, DUE_SOON_DAYS, type Status } from "@/lib/training";
import { saveCourseAction, recordTrainingAction, importTrainingAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";

export const metadata = { title: "Training and qualifications" };
const PAGE = 100;

/**
 * Required security and privacy training and DoD 8140 qualifications (AT-2, AT-3, AT-4): the courses, who each applies
 * to, and where each person stands. Administrators keep the records; each person sees their own on the Account page.
 */
export default async function Training({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/training";
  const { courses, people } = await everyonesTraining();
  const active = courses.filter((c) => c.active);
  const rows = people.map((p) => ({ ...p, overall: (p.items.length ? worst(p.items.map((i) => i.status)) : null) as Status | null }));
  const count = (st: Status) => rows.reduce((n, p) => n + p.items.filter((i) => i.status === st).length, 0);
  const attention = rows.filter((p) => p.overall && p.overall !== "Current");
  const FILTERS = [["all", "Everyone with required training"], ["attention", "Needs attention"], ["expired", "Expired or missing"]] as const;
  const show = FILTERS.some(([k]) => k === sp.show) ? sp.show : "all";
  const ql = (sp.q ?? "").trim().toLowerCase();
  const matching = rows.filter((p) => p.items.length)
    .filter((p) => show === "all" || (show === "attention" ? p.overall !== "Current" : p.overall === "Expired" || p.overall === "Missing"))
    .filter((p) => !ql || p.username.toLowerCase().includes(ql) || p.display_name.toLowerCase().includes(ql));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE)), pg = Math.min(Math.max(1, Math.floor(Number(sp.page) || 1)), pages);
  const shown = matching.slice((pg - 1) * PAGE, pg * PAGE);
  const editing = sp.course ? courses.find((c) => c.id === Number(sp.course)) : undefined;
  const person = sp.person ? rows.find((p) => p.id === Number(sp.person)) : undefined;
  const history = person ? await historyOf(person.id) : [];
  const picker = people.map((p) => ({ id: p.id, display_name: p.display_name, username: p.username }));
  const listHref = (o: { show?: string; page?: number }) => { const u = new URLSearchParams(); const sh = o.show ?? show; if (sh !== "all") u.set("show", sh); if (ql) u.set("q", sp.q ?? ""); if ((o.page ?? 1) > 1) u.set("page", String(o.page)); const t = u.toString(); return `${back}${t ? `?${t}` : ""}#people`; };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="head"><div><h1>Training and qualifications</h1><div className="sub">Required security and privacy training and DoD 8140 qualifications, and who is current (AT-2, AT-3, AT-4).</div></div>
        <div className="actions"><a className="btn auto" href="/api/admin/training">Export status (CSV)</a></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Required courses" v={active.length} h={`${courses.length - active.length} retired`} />
        <Kpi l="People who need attention" v={attention.length} h={`of ${rows.filter((p) => p.items.length).length} with required training`} />
        <Kpi l="Expired or missing" v={count("Expired") + count("Missing")} h={`${count("Expired")} expired, ${count("Missing")} never recorded`} />
        <Kpi l="Due soon" v={count("Due soon")} h={`Expiring within ${DUE_SOON_DAYS} days`} />
      </div>

      {!courses.length && (
        <div className="card"><p style={{ margin: 0 }}>No courses yet. Add the training your policy requires below: for example the annual Cyber Awareness Challenge for everyone, role-based training for ISSMs and ISSOs, and the certifications DoD 8140 asks of each work role. People are then checked against the courses that apply to them, and hear by email when theirs are due.</p></div>
      )}

      <div className="card tight" id="courses">
        <h2>Courses</h2>
        {courses.length > 0 && <div className="tw"><table>
          <thead><tr><th scope="col">Course</th><th scope="col">Kind</th><th scope="col">Required for</th><th scope="col">Stays current</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{courses.map((c) => (
            <tr key={c.id} id={`course-${c.id}`}>
              <td><b>{c.name}</b>{!c.active && <> <Chip v="Retired" tone="" /></>}{c.description && <div className="small mut">{c.description}</div>}</td>
              <td className="small">{c.kind} <span className="mut mono">{KINDS.find((k) => k.id === c.kind)?.control.toUpperCase().replace(/\.(\d+)/, "($1)")}</span></td>
              <td className="small">{audienceText(audienceOf(c.audience))}</td>
              <td className="small nowrap">{c.months_valid ? `${c.months_valid} months` : "Doesn't expire"}</td>
              <td><Link className="btn sm" href={`${back}?course=${c.id}#course-form`}>Edit</Link></td>
            </tr>
          ))}</tbody>
        </table></div>}
        <form action={saveCourseAction} id="course-form" style={{ padding: "0 12px 12px" }}>
          <Back to={back} />{editing && <Hidden name="course_id" value={editing.id} />}
          <h3>{editing ? `Edit ${editing.name}` : "Add a course"}</h3>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Name<input name="name" required maxLength={200} defaultValue={editing?.name} placeholder="Cyber Awareness Challenge" /></label>
            <label className="f">Kind<KeyedSelect name="kind" defaultValue={editing?.kind ?? "Awareness"}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.id}</option>)}</KeyedSelect></label>
            <label className="f">Months it stays current<input name="months_valid" type="number" min={0} max={120} defaultValue={editing?.months_valid ?? DEFAULT_MONTHS} required /></label>
          </div>
          <fieldset><legend className="small">Required for</legend>
            <div className="row" style={{ flexWrap: "wrap", gap: "4px 16px" }}>{AUDIENCES.map((a) => <label key={a.id} className="chk"><input type="checkbox" name="audience" value={a.id} defaultChecked={editing ? audienceOf(editing.audience).includes(a.id) : a.id === "everyone"} /> {a.label}</label>)}</div>
          </fieldset>
          <label className="f">Description (optional)<input name="description" maxLength={2000} defaultValue={editing?.description} placeholder="Where to take it, or which certifications count" /></label>
          <label className="chk"><input type="checkbox" name="active" defaultChecked={editing ? !!editing.active : true} /> Required now (clear to retire it and keep its records)</label>
          <p className="small mut">Months 0 means a completion never expires. A role means anyone holding it on any system, directly or through an organization unit. External assessors are not included.</p>
          <div className="actions">
            <button className="sm">{editing ? "Save course" : "Add course"}</button>
            {editing && <button className="sm danger" name="op" value="delete">Delete</button>}
            {editing && <Link className="btn sm" href={back}>Cancel</Link>}
          </div>
        </form>
      </div>

      <div className="grid g2">
        <form action={recordTrainingAction} className="card" id="record">
          <Back to={person ? `${back}?person=${person.id}#person` : back} />
          <h2>Record a completion</h2>
          <PeopleList id="trainees" people={picker} />
          <label className="f">Person<PersonPicker name="user_id" people={picker} list="trainees" value={person?.id} label="Person who completed it" /></label>
          <label className="f">Course<KeyedSelect name="course_id" required defaultValue=""><option value="" disabled>Choose…</option>{active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</KeyedSelect></label>
          <div className="row">
            <label className="f">Completed<input type="date" name="completed_on" required max={today} /></label>
            <label className="f">Expires (if not the usual)<input type="date" name="expires_on" /></label>
          </div>
          <label className="f">Certificate or reference (optional)<input name="reference" maxLength={200} placeholder="Certificate number, or where the certificate is kept" /></label>
          <button className="pri" disabled={!active.length}>Record completion</button>
        </form>
        <form action={importTrainingAction} className="card">
          <Back to={back} />
          <h2>Import completions</h2>
          <p className="small">A spreadsheet from your training system (.csv or .xlsx) with the columns <b>Username</b> or <b>Email</b>, <b>Course</b> (the course&apos;s name here) and <b>Completed</b>, and optionally <b>Expires</b> and <b>Reference</b>. A completion already recorded is skipped. <a href="/api/admin/training?template=1">Download a template</a>.</p>
          <label className="f">Spreadsheet<input type="file" name="file" accept=".csv,.tsv,.txt,.xlsx" required /></label>
          <label className="chk"><input type="checkbox" name="check_only" /> Check only: report what would be recorded</label>
          <button className="sm">Import</button>
        </form>
      </div>

      {person && (
        <div className="card" id="person">
          <h2>{person.display_name} <span className="mut small">{person.username}</span></h2>
          <p className="small">{person.roles.length ? `Holds ${person.roles.join(", ")}` : "Holds no system role"}{person.is_admin ? "; administrator" : ""}.</p>
          {person.items.length ? <ul className="small" style={{ paddingLeft: 18 }}>{person.items.map((i) => <li key={i.course.id}><Chip v={i.status} tone={STATUS_TONE[i.status]} /> {i.course.name}{i.completed_on && <> · completed {i.completed_on}</>}{i.expires && <> · {i.status === "Expired" ? "expired" : "expires"} {i.expires}</>}</li>)}</ul> : <p className="small mut">No course is required of this person.</p>}
          <h3>All completions</h3>
          {history.length ? <div className="tw"><table className="small">
            <thead><tr><th scope="col">Course</th><th scope="col">Completed</th><th scope="col">Expires</th><th scope="col">Reference</th><th scope="col">Recorded</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{history.map((h) => (
              <tr key={h.id}><td>{h.course}</td><td className="nowrap">{h.completed_on}</td><td className="nowrap">{h.expires_on ?? "usual"}</td><td>{h.reference}</td><td className="nowrap">{h.recorded_at.slice(0, 10)}{h.source === "import" ? " (import)" : ""}{h.by ? ` by ${h.by}` : ""}</td>
                <td><form action={recordTrainingAction}><Back to={`${back}?person=${person.id}#person`} /><Hidden name="record_id" value={h.id} /><button className="sm danger" name="op" value="delete">Delete</button></form></td></tr>
            ))}</tbody>
          </table></div> : <p className="small mut">None recorded.</p>}
        </div>
      )}

      <div className="card tight" id="people">
        <h2>People</h2>
        <form className="row" method="get" style={{ padding: "0 12px" }}>
          <label className="f">Show<KeyedSelect name="show" defaultValue={show}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</KeyedSelect></label>
          <label className="f" style={{ flex: 2 }}>Name or username<input name="q" defaultValue={sp.q ?? ""} /></label>
          <button className="auto sm" style={{ marginBottom: 10 }}>Filter</button>
        </form>
        {shown.length ? <div className="tw"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Overall</th><th scope="col">Courses not current</th></tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.id}>
              <td><Link href={`${back}?person=${p.id}#person`}><b>{p.display_name}</b></Link> <span className="mut small">{p.username}</span>{p.roles.length > 0 && <div className="small mut">{p.roles.join(", ")}</div>}</td>
              <td>{p.overall && <Chip v={p.overall} tone={STATUS_TONE[p.overall]} />}</td>
              <td className="small">{p.items.filter((i) => i.status !== "Current").map((i) => `${i.course.name} (${i.status.toLowerCase()}${i.expires ? ` ${i.expires}` : ""})`).join("; ") || <span className="mut">All {p.items.length} current</span>}</td>
            </tr>
          ))}</tbody>
        </table></div> : <p className="small mut" style={{ padding: "0 12px 12px" }}>{courses.length ? "No one matches." : "Add a course first."}</p>}
        {pages > 1 && <p className="small" style={{ padding: "0 12px 12px" }}>Page {pg} of {pages}. {pg > 1 && <Link href={listHref({ page: pg - 1 })}>Previous</Link>} {pg < pages && <Link href={listHref({ page: pg + 1 })}>Next</Link>}</p>}
      </div>
    </>
  );
}
