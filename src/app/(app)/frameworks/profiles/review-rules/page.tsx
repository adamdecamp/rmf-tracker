import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { reviewRules, REVIEW_RULES, REVIEW_RULE_LABEL } from "@/lib/profile-assess";
import { profileAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Assessment review rules" };

export default async function ReviewRulesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const rows = reviewRules(u), back = "/frameworks/profiles/review-rules";
  return (
    <>
      <div className="head"><div><h1>Assessment review rules</h1><div className="sub">How <Link href="/frameworks/profiles">framework profile</Link> assessments are completed. <b>Two-person</b> (the default): the assessment is submitted, then someone else who may assess it approves or returns it. <b>Single-person</b>: completing it finalizes it at once. A system follows its own choice, else its nearest business unit&apos;s, else the organization&apos;s; organization-wide assessments follow the organization&apos;s. An administrator sets any of them; a system&apos;s ISSM sets the system&apos;s, and an ISSM named on a business unit (or one above it) sets the unit&apos;s. Every change is audited and applies to assessments submitted from then on: one already waiting for review keeps the two-person rule it was submitted under.</div></div></div>
      <Flash sp={sp} />
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Scope</th><th scope="col">Rule in force</th><th scope="col">Set at</th><th scope="col"><span className="sr-only">Change</span></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={`${r.kind}-${r.system_id ?? r.unit_id ?? 0}`}>
            <td>{r.system_id ? <Link href={`/systems/${r.system_id}`}>{r.scope}</Link> : <b>{r.scope}</b>}<div className="small mut">{r.kind}</div></td>
            <td><Chip v={r.rule === "two-person" ? "Two-person" : "Single-person"} tone={r.rule === "two-person" ? "ok" : "warn"} /></td>
            <td className="small">{r.own ? (r.kind === "Organization" ? "Organization setting" : "Its own choice") : `Inherited from ${r.from}`}</td>
            <td>{r.editable ? (
              <form action={profileAction} className="row" style={{ gap: 6 }}>
                <Back to={back} /><Hidden name="op" value="review-rule" /><Hidden name="system_id" value={r.system_id ?? 0} /><Hidden name="unit_id" value={r.unit_id ?? 0} />
                <label className="f"><span className="sr-only">Rule for {r.scope}</span><KeyedSelect name="rule" defaultValue={r.kind !== "Organization" && !r.own ? "inherit" : r.rule}>
                  {r.kind !== "Organization" && <option value="inherit">Follow the rule above ({r.own ? "clear this choice" : "as now"})</option>}
                  {REVIEW_RULES.map((x) => <option key={x} value={x}>{REVIEW_RULE_LABEL[x]}</option>)}
                </KeyedSelect></label>
                <button className="sm">Save</button>
              </form>) : <span className="small mut">{r.kind === "System" ? "Set by an administrator or the system's ISSM" : r.kind === "Business unit" ? "Set by an administrator or the unit's ISSM" : "Set by an administrator"}</span>}</td>
          </tr>))}</tbody>
      </table></div></div>
    </>
  );
}
