import Link from "next/link";
import { requireAdminPage, isPrefetch, audit } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { allPersonnel, disabledPersonnel, personRecord, investigationDue, verificationStale, ELIGIBILITY, INVESTIGATIONS } from "@/lib/personnel";
import { savePersonnel, deletePersonnel, importPersonnelAction, removeAllRolesAction, reassignOwnedAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";

export const metadata = { title: "Personnel security" };
const PAGE = 100;

const TONE = { ok: "ok", warn: "warn", bad: "bad" } as const;
/** "this month", "3 months ago", "2 years ago": how long since a date, for reading at a glance. */
const monthsAgo = (d: string, today: string) => {
  const m = (Number(today.slice(0, 4)) - Number(d.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(d.slice(5, 7));
  return m <= 0 ? "this month" : m < 24 ? `${m} month${m === 1 ? "" : "s"} ago` : `${Math.floor(m / 12)} years ago`;
};

export default async function Personnel({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const admin = await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/personnel";
  const people = allPersonnel();
  const leavers = disabledPersonnel();
  const activePeople = people.map((p) => ({ id: p.id, display_name: p.display_name, username: p.username }));
  const editing = sp.edit ? people.find((p) => p.id === Number(sp.edit)) ?? leavers.find((p) => p.id === Number(sp.edit)) : undefined;
  const editingHighest = editing && "highest" in editing ? editing.highest : "";
  const rec = editing ? personRecord(editing.id) : undefined;
  // Opening one person's record is PII access, so it is audited (not prefetches, and not the page shown again after a save, which is audited itself).
  if (editing && !sp.ok && !sp.err && !(await isPrefetch())) audit(admin, "Viewed personnel security record", { entity: "user", id: editing.username });
  const heldRoles = editing ? all<{ role: string; name: string; unit: string | null }>(
    "SELECT DISTINCT e.role, s.name, o.name AS unit FROM effective_roles e JOIN systems s ON s.id = e.system_id LEFT JOIN org_units o ON o.id = e.via_unit WHERE e.user_id = ? ORDER BY s.name, e.role", editing.id) : [];
  const updatedBy = rec?.updated_by ? get<{ username: string }>("SELECT username FROM users WHERE id = ?", rec.updated_by)?.username : undefined;
  const today = new Date().toISOString().slice(0, 10);
  const recorded = people.filter((p) => p.rec).length;
  const onClassified = people.filter((p) => p.highest);
  const short = onClassified.filter((p) => p.check.tone === "bad").length;
  const stale = (p: (typeof people)[number]) => !!p.highest && verificationStale(p.rec, today);
  // Which accounts the list shows: everyone, those with a problem or warning, those on classified systems, or those without a record.
  const FILTERS = [["all", "All"], ["attention", "Needs attention"], ["classified", "On classified systems"], ["none", "No record"], ["stale", "Verify again"]] as const;
  const show = FILTERS.some(([k]) => k === sp.show) ? sp.show : "all";
  const pick: Record<string, (p: (typeof people)[number]) => boolean> = { all: () => true, attention: (p) => p.check.tone !== "ok", classified: (p) => !!p.highest, none: (p) => !p.rec, stale };
  // The list is searched and paged, so thousands of accounts don't make one huge page.
  const q = (sp.q ?? "").trim(), ql = q.toLowerCase();
  const matching = people.filter(pick[show]).filter((p) => !ql || p.username.toLowerCase().includes(ql) || p.display_name.toLowerCase().includes(ql));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE)), pg = Math.min(Math.max(1, Math.floor(Number(sp.page) || 1)), pages);
  const shown = matching.slice((pg - 1) * PAGE, pg * PAGE);
  const listHref = (o: { show?: string; page?: number }) => { const u = new URLSearchParams(); const sh = o.show ?? show; if (sh !== "all") u.set("show", sh); if (q) u.set("q", q); if ((o.page ?? 1) > 1) u.set("page", String(o.page)); const t = u.toString(); return `${back}${t ? `?${t}` : ""}#accounts`; };
  const opts = (list: readonly string[]) => list.map((x) => <option key={x} value={x}>{x}</option>);
  return (
    <>
      <div className="head"><div><h1>Personnel security</h1><div className="sub">Eligibility, investigation and SF 312 for each account (PS-3, PS-6). Administrators only: these records are PII.</div></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Active accounts" v={people.length} />
        <Kpi l="With a record" v={recorded} h={`${people.filter((p) => p.rec?.interim).length} with interim eligibility`} />
        <Kpi l="On classified systems" v={onClassified.length} h="Holding a role on a Confidential, Secret or Top Secret system" />
        <Kpi l="Not cleared for them" v={short} h="Missing eligibility at the system's level, or an SF 312" />
        <Kpi l="Investigations due" v={people.filter((p) => { const d = p.rec ? investigationDue(p.rec) : null; return !!d && d <= today; }).length} h="Past the reinvestigation date, not in continuous vetting" />
        <Kpi l="Verify again" v={people.filter(stale).length} h="On a classified system, last verified against the system of record over a year ago" />
      </div>

      {editing && (
        <form action={savePersonnel} className="card" id="person-form" key={`person-${editing.id}`}>
          <Back to={`${back}?edit=${editing.id}#person-form`} /><Hidden name="user_id" value={editing.id} /><Hidden name="seen_at" value={rec?.updated_at ?? ""} />
          <h2>{editing.display_name} <span className="small mut" style={{ fontWeight: 400 }}>{editing.username}</span></h2>
          <p className="small" style={{ margin: "0 0 4px" }}>{heldRoles.length ? <>Roles: {heldRoles.map((r) => `${r.role} on ${r.name}${r.unit ? ` (through ${r.unit})` : ""}`).join(", ")}.</> : <span className="mut">Holds no system roles.</span>}</p>
          {rec && (() => {
            const due = investigationDue(rec);
            const k = editing && "check" in editing ? editing.check : null;
            return <>
              {due && <p className="small" style={{ margin: "0 0 4px" }}>{due <= today ? <Chip v={`Reinvestigation was due ${due}`} tone="warn" /> : <>Current until {due} without continuous vetting.</>}</p>}
              {k && k.tone !== "ok" && <ul className="small" style={{ paddingLeft: 18, margin: "0 0 6px" }}>{[...k.problems, ...k.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </>;
          })()}
          {rec && <p className="small mut" style={{ margin: "0 0 4px" }}>Last updated {(rec.updated_at ?? "").slice(0, 16).replace("T", " ")} UTC{updatedBy ? ` by ${updatedBy}` : ""}.</p>}
          <p className="small mut" style={{ marginTop: 0 }}>Copy the values from the system of record (for example DISS); this app doesn&apos;t connect to it. {editing && !("highest" in editing) ? "The account is disabled." : editingHighest ? `Holds a role on a ${editingHighest} system.` : "Holds no role on a classified system."}</p>
          <div className="grid g3" style={{ gap: 10 }}>
            <div>
              <Field label="Eligibility"><KeyedSelect name="eligibility" defaultValue={rec?.eligibility ?? ""}><option value="">Not recorded</option>{opts(ELIGIBILITY)}</KeyedSelect></Field>
              <label className="chk"><input type="checkbox" name="interim" value="1" defaultChecked={!!rec?.interim} /> Interim, pending final adjudication</label>
            </div>
            <Field label="Investigation" hint="Tier 3 supports Confidential and Secret; Tier 5 supports Top Secret"><KeyedSelect name="investigation" defaultValue={rec?.investigation ?? ""}><option value="">Not recorded</option>{opts(INVESTIGATIONS)}</KeyedSelect></Field>
            <Field label="Investigation closed on"><input type="date" name="investigated_on" max={today} defaultValue={rec?.investigated_on ?? ""} /></Field>
          </div>
          <div className="grid g3" style={{ gap: 10 }}>
            <label className="f" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" name="cv_enrolled" value="1" defaultChecked={!!rec?.cv_enrolled} /> Enrolled in continuous vetting</label>
            <Field label="SF 312 signed on" hint="Classified Information Nondisclosure Agreement (PS-6)"><input type="date" name="nda_signed_on" max={today} defaultValue={rec?.nda_signed_on ?? ""} /></Field>
            <Field label="Security debriefing on" hint="When access ended (PS-4)"><input type="date" name="debriefed_on" max={today} defaultValue={rec?.debriefed_on ?? ""} /></Field>
          </div>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Last verified on"><input type="date" name="verified_on" max={today} defaultValue={rec?.verified_on ?? ""} /></Field>
            <Field label="Verified in" hint="Such as DISS, or the security office"><input name="verified_in" maxLength={100} defaultValue={rec?.verified_in ?? ""} /></Field>
            <div />
          </div>
          <Field label="Notes" hint="No investigation details; record only what access decisions need"><textarea name="notes" rows={2} maxLength={2000} defaultValue={rec?.notes ?? ""} /></Field>
          <div className="actions"><button>Save</button><Link className="btn" href={back}>Cancel</Link></div>
        </form>
      )}
      {editing && rec && (
        <form action={deletePersonnel} className="card tight">
          <Back to={back} /><Hidden name="user_id" value={editing.id} />
          <button className="sm danger">Delete this record</button> <span className="small mut">For example when the person no longer needs access. The account itself stays.</span>
        </form>
      )}

      {leavers.length > 0 && (
        <div className="card" id="disabled">
          <PeopleList id="takers" people={activePeople} />
          <h2>Disabled accounts with something left to do <span className="small mut" style={{ fontWeight: 400 }}>{leavers.length}</span></h2>
          <p className="small mut" style={{ marginTop: 0 }}>When a person leaves or no longer needs access (PS-4): remove their roles on each system&apos;s Prepare tab and their unit roles on the Organization page, and record the security debriefing for anyone who signed an SF 312.</p>
          <div className="tx"><table>
            <thead><tr><th scope="col">Person</th><th scope="col">Disabled</th><th scope="col">Left to do</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{leavers.map((p) => (
              <tr key={p.id}>
                <td>{p.display_name}<div className="small mut">{p.username}</div></td>
                <td className="small">{p.disabled_reason ?? "Disabled"}</td>
                <td><ul className="small" style={{ paddingLeft: 16, margin: 0 }}>{p.problems.map((x, i) => <li key={i}>{x}</li>)}</ul></td>
                <td>
                  <div className="actions">
                    <Link className="btn sm" href={`${back}?edit=${p.id}#person-form`}>{p.rec ? "Edit" : "Add record"}</Link>
                    {p.owned > 0 && (
                      <form action={reassignOwnedAction} className="actions"><Back to={`${back}#disabled`} /><Hidden name="user_id" value={p.id} />
                        <PersonPicker name="to_id" people={activePeople} list="takers" label={`Person to take ${p.display_name}'s owned work`} />
                        <button className="sm">Reassign</button>
                      </form>
                    )}
                    {(p.systems > 0 || p.units > 0 || p.own_certs > 0 || p.own_facilities > 0) && (
                      <form action={removeAllRolesAction}><Back to={`${back}#disabled`} /><Hidden name="user_id" value={p.id} />
                        <button className="sm danger" aria-label={`Remove every system and unit role from ${p.display_name}`}>Remove all roles</button>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      <form action={importPersonnelAction} className="card">
        <Back to={back} />
        <h2>Import or export</h2>
        <p className="small mut" style={{ marginTop: 0 }}>
          A CSV or Excel sheet, such as a roster from the security office, with a Username or Email column and any of these: Eligibility (TS/SCI reads as Top Secret, and "Interim Secret" as Secret marked interim), Interim (yes or no), Investigation (Tier 3, T5R),
          Investigation Closed, Continuous Vetting (yes or no), SF 312 Signed, Security Debriefing, Verified On, Verified In and Notes. Only the columns present are changed, and a blank cell clears that value.
          Any problem stops the whole import. <a href="/api/admin/personnel">Export every account (CSV)</a> in the same columns.
        </p>
        <div className="row">
          <label className="f">Spreadsheet<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label>
          <label className="chk auto"><input type="checkbox" name="check_only" defaultChecked /> Check only</label>
          <button className="auto sm" style={{ marginBottom: 10 }}>Import</button>
        </div>
      </form>

      <div className="card" id="accounts">
        <h2>Accounts</h2>
        <nav className="actions" aria-label="Show accounts" style={{ marginBottom: 8 }}>{FILTERS.map(([k, label]) => (
          <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={listHref({ show: k })}>{label} ({people.filter(pick[k]).length})</Link>
        ))}</nav>
        <form method="get" action={`${back}#accounts`} className="row" role="search" aria-label="Find a person" style={{ alignItems: "flex-end" }}>
          {show !== "all" && <Hidden name="show" value={show} />}
          <label className="f">Find an account<input name="q" defaultValue={q} placeholder="Username or name" /></label>
          <button className="auto sm" style={{ marginBottom: 10 }}>Search</button>
          {q && <Link className="auto small" href={`${back}${show !== "all" ? `?show=${show}` : ""}#accounts`} style={{ marginBottom: 14 }}>Clear</Link>}
        </form>
        {matching.length > PAGE && <p className="small mut">{(pg - 1) * PAGE + 1}–{(pg - 1) * PAGE + shown.length} of {matching.length}{" · "}{pg > 1 && <Link href={listHref({ page: pg - 1 })}>Previous</Link>}{pg > 1 && pg < pages && " · "}{pg < pages && <Link href={listHref({ page: pg + 1 })}>Next</Link>}{` (page ${pg} of ${pages})`}</p>}
        <p className="small mut" style={{ marginTop: 0 }}>Each account is checked against the highest classification among the systems it holds a role on, from their registration profiles. A system&apos;s own list is on its Prepare tab.</p>
        <div className="tx"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Eligibility</th><th scope="col">Investigation</th><th scope="col">SF 312</th><th scope="col">Verified</th><th scope="col">Check</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{!shown.length && <tr><td colSpan={7} className="mut">No accounts match.</td></tr>}{shown.map((p) => {
            const due = p.rec ? investigationDue(p.rec) : null;
            return (
              <tr key={p.id}>
                <td>{p.display_name}<div className="small mut">{p.username}{p.highest ? ` · roles on a ${p.highest} system` : p.systems ? ` · ${p.systems} system${p.systems === 1 ? "" : "s"}` : ""}</div></td>
                <td>{p.rec?.eligibility ? <>{p.rec.eligibility}{p.rec.interim ? <div className="small mut">Interim</div> : null}</> : <span className="mut">Not recorded</span>}</td>
                <td>{p.rec?.investigation ? <>{p.rec.investigation}{p.rec.investigated_on ? `, ${p.rec.investigated_on}` : ""}{p.rec.cv_enrolled ? <div className="small">Continuous vetting</div> : due ? <div className="small mut">{due <= today ? `Reinvestigation was due ${due}` : `Current until ${due}`}</div> : null}</> : <span className="mut">Not recorded</span>}</td>
                <td>{p.rec?.nda_signed_on ?? <span className="mut">None</span>}</td>
                <td>{p.rec?.verified_on ? <>{p.rec.verified_on}<div className="small mut">{monthsAgo(p.rec.verified_on, today)}{p.rec.verified_in ? ` · ${p.rec.verified_in}` : ""}</div></> : <span className="mut">Never</span>}</td>
                <td>{p.check.tone === "ok" ? <Chip v="OK" tone="ok" /> : <><Chip v={p.check.tone === "bad" ? "Not cleared" : "Check"} tone={TONE[p.check.tone]} /><ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...p.check.problems, ...p.check.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul></>}</td>
                <td><Link className="btn sm" href={`${back}?edit=${p.id}#person-form`}>{p.rec ? "Edit" : "Add record"}</Link></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </div>
    </>
  );
}
