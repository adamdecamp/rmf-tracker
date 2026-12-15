import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { reviewState, reviewHistory, CATEGORIES, REPEAT_THRESHOLD, subjectOf, SHOW_PER_CATEGORY, MIN_EVERY_DAYS, MAX_EVERY_DAYS } from "@/lib/audit-review";
import { recordAuditReviewAction, saveAuditReviewEveryAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "Audit record review" };

const TONE = { "Never reviewed": "bad", Overdue: "bad", "Due soon": "warn", Current: "ok" } as const;
const when = (at: string | null) => (at ? at.slice(0, 16).replace("T", " ") : "—");

/**
 * Audit record review (AU-6): the notable entries written since the last review, grouped so they can be read in a few
 * minutes, and the reviewer's sign-off. The full log stays on the Audit log page.
 */
export default async function AuditReview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/audit/review";
  const { last, every, due, summary: s, nothingNew } = await reviewState(u);
  const history = await reviewHistory();
  const label = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

  return (
    <>
      <div className="head"><div><h1>Audit record review</h1><div className="sub">Read what happened since the last review, look into anything unusual, and sign off (AU-6).</div></div>
        <div className="actions"><Link className="btn auto" href="/admin/audit">Full audit log</Link></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Last review" v={last ? last.reviewed_at.slice(0, 10) : "None"} h={last ? `by ${last.reviewer}` : "No review recorded yet"} />
        <Kpi l="Next review" v={<Chip v={due.state === "Current" || due.state === "Due soon" ? `Due ${due.due}` : due.state === "Overdue" ? `Overdue since ${due.due}` : "Due now"} tone={TONE[due.state]} />} h={`Every ${every} day${every === 1 ? "" : "s"}`} />
        <Kpi l="Entries to review" v={nothingNew ? 0 : s.total} h={!nothingNew ? `${when(s.firstAt)} to ${when(s.lastAt)} UTC` : "Nothing new since the last review"} />
        <Kpi l="Notable" v={s.notable} h={s.groups.length ? s.groups.map((g) => `${g.count} ${g.label.toLowerCase()}`).slice(0, 2).join(", ") + (s.groups.length > 2 ? ", …" : "") : "None"} />
      </div>

      {nothingNew ? (
        <div className="card"><p style={{ margin: 0 }}>Nothing has been written to the audit log since the last review{last ? ` (entries up to ${last.to_id})` : ""}{s.total ? ", apart from recording it" : ""}. The next review is due {due.due ?? "when there is something to review"}.</p></div>
      ) : (
        <>
          {(s.repeated.length > 0 || s.own > 0) && (
            <div className="card" id="attention">
              <h2>Look at these first</h2>
              <ul style={{ margin: 0 }}>
                {s.repeated.map((r) => <li key={r.who}><b>{r.count} failed or refused sign-ins</b> for <span className="mono">{r.who}</span>, {when(r.first)} to {when(r.last)} UTC. {REPEAT_THRESHOLD} or more in one period can mean someone is guessing the password; check with the person and the sign-in source.</li>)}
                {s.own > 0 && <li>{s.own} notable entr{s.own === 1 ? "y is" : "ies are"} your own action{s.own === 1 ? "" : "s"}. Ask another administrator to look over those, so nobody reviews only their own work (AU-6, AC-5).</li>}
              </ul>
            </div>
          )}

          {s.groups.length === 0 ? (
            <div className="card"><p style={{ margin: 0 }}>None of the {s.total} new entries is a sign-in failure, account or privilege change, settings change, deletion, export or change to the audit trail. They are routine work; skim them in the full log if your procedure asks for it.</p></div>
          ) : (
            <div className="card tight" id="notable">
              <h2>Notable entries</h2>
              <p className="small" style={{ padding: "0 16px" }}>Grouped by what to look for, most important first. Open a group to read its entries, newest first. Routine work (editing controls, statements, POA&M items and the like) is left out; it is still in the full log.</p>
              {s.groups.map((g) => (
                <details key={g.id} className="rev-group" open={g.id === "audit" || g.id === "signin" || g.id === "spill"}>
                  <summary><b>{g.label}</b> <span className="mut">({g.count})</span><div className="small mut">{g.why}</div></summary>
                  <div className="tw"><table className="small">
                    <thead><tr><th scope="col">When (UTC)</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">System</th><th scope="col">Details</th></tr></thead>
                    <tbody>{g.shown.map((e) => (
                      <tr key={e.id}><td className="nowrap">{when(e.at)}</td><td>{(e.username ?? "system") === "system" && subjectOf(e) !== "system" ? <>{subjectOf(e)} <span className="mut">(name typed)</span></> : e.username ?? "system"}</td><td>{e.action}</td>
                        <td>{e.system_id ? <Link href={`/systems/${e.system_id}`}>{e.system_id}</Link> : "—"}</td>
                        <td className="mono" style={{ maxWidth: 380, overflowWrap: "anywhere" }}>{e.details}</td></tr>
                    ))}</tbody>
                  </table></div>
                  {g.count > SHOW_PER_CATEGORY && <p className="small mut" style={{ padding: "0 16px" }}>Showing the newest {SHOW_PER_CATEGORY} of {g.count}. Search the full audit log for the rest.</p>}
                </details>
              ))}
            </div>
          )}

          {s.actors.length > 0 && (
            <div className="card">
              <h2>Who did the notable things</h2>
              <p className="small">{s.actors.map((a) => `${a.who} (${a.count})`).join(", ")}. Anyone unexpected here, or far more active than usual, is worth a question.</p>
            </div>
          )}

          <form action={recordAuditReviewAction} className="card" id="sign-off">
            <Back to={back} /><Hidden name="to_id" value={s.toId!} />
            <h2>Sign off this review</h2>
            <p className="small">Covers entries {s.fromId} to {s.toId}. The audit chain is checked when you record it, and the review is written to the audit log. Entries written after this page loaded are left for the next review.</p>
            <label className="f">What you looked at and what you found<textarea name="notes" required rows={4} maxLength={8000} placeholder="Read all notable entries. 6 failed sign-ins for jsmith were the person locked out after a password change (confirmed by phone). New ISSO account for system 4 matches ticket 1234. Nothing else unusual." /></label>
            <label className="chk"><input type="checkbox" name="needs_follow_up" /> Something needs follow-up</label>
            <label className="f">Follow-up: what, and who is doing it<textarea name="follow_up" rows={2} maxLength={4000} placeholder="Ask the ISSM to confirm the export of the account roster on 12-10. Report as an incident if it wasn't approved." /></label>
            <button className="pri">Record review of {s.total} entr{s.total === 1 ? "y" : "ies"}</button>
          </form>
        </>
      )}

      <div className="card tight" id="history">
        <h2>Past reviews</h2>
        {history.length === 0 ? <p className="small" style={{ padding: "0 16px" }}>None yet. Each review you record is listed here with what it covered, so an assessor can see reviews happen as often as your policy says.</p> : (
          <div className="tw"><table className="small">
            <thead><tr><th scope="col">Reviewed (UTC)</th><th scope="col">Reviewer</th><th scope="col">Entries</th><th scope="col">Notable</th><th scope="col">Chain</th><th scope="col">Findings</th></tr></thead>
            <tbody>{history.map((r) => {
              const counts = (() => { try { return Object.entries(JSON.parse(r.counts) as Record<string, number>); } catch { return []; } })();
              return (
                <tr key={r.id}><td className="nowrap">{when(r.reviewed_at)}</td><td>{r.reviewer}</td>
                  <td className="nowrap">{r.from_id ?? "—"} to {r.to_id} ({r.entries})</td>
                  <td>{r.notable}{counts.length > 0 && <div className="mut">{counts.map(([k, n]) => `${n} ${label(k).toLowerCase()}`).join(", ")}</div>}</td>
                  <td><Chip v={r.chain_ok ? "Intact" : "Broken"} tone={r.chain_ok ? "ok" : "bad"} />{r.head_hash && <div className="mono mut" title={r.head_hash}>{r.head_hash.slice(0, 12)}…</div>}</td>
                  <td style={{ whiteSpace: "pre-wrap", maxWidth: 420 }}>{r.notes}{r.follow_up && <div><Chip v="Follow-up" tone="warn" /> {r.follow_up}</div>}</td></tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>

      <form action={saveAuditReviewEveryAction} className="card row" style={{ alignItems: "end" }}>
        <Back to={back} />
        <label className="f">Review every (days)<input name="every_days" type="number" min={MIN_EVERY_DAYS} max={MAX_EVERY_DAYS} defaultValue={every} required /></label>
        <p className="small mut" style={{ flex: 3 }}>Set the frequency your AU-6 policy names; weekly is common for moderate and high systems. Administrators get an email reminder when a review is overdue.</p>
        <button className="auto" style={{ marginBottom: 10 }}>Save</button>
      </form>
    </>
  );
}
