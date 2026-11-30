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
      <div className="head"><div><h1>Assessment review rules</h1><div className="sub">How <Link href="/frameworks/profiles">framework profile</Link> assessments are completed, chosen for each system and once for organization-wide assessments. <b>Two-person</b> (the default): the assessment is submitted, then someone else who may assess it approves or returns it. <b>Single-person</b>: completing it finalizes it at once. An administrator, or the system&apos;s ISSM, chooses; every change is audited. A change applies to assessments completed from then on, and each completed assessment records the rule it was completed under.</div></div></div>
      <Flash sp={sp} />
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Scope</th><th scope="col">Rule in force</th><th scope="col"><span className="sr-only">Change</span></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.system_id ?? 0}>
            <td>{r.system_id ? <Link href={`/systems/${r.system_id}`}>{r.scope}</Link> : <b>{r.scope}</b>}</td>
            <td><Chip v={r.rule === "two-person" ? "Two-person" : "Single-person"} tone={r.rule === "two-person" ? "ok" : "warn"} /></td>
            <td>{r.editable ? (
              <form action={profileAction} className="row" style={{ gap: 6 }}>
                <Back to={back} /><Hidden name="op" value="review-rule" /><Hidden name="system_id" value={r.system_id ?? 0} />
                <label className="f"><span className="sr-only">Rule for {r.scope}</span><KeyedSelect name="rule" defaultValue={r.rule}>{REVIEW_RULES.map((x) => <option key={x} value={x}>{REVIEW_RULE_LABEL[x]}</option>)}</KeyedSelect></label>
                <button className="sm">Save</button>
              </form>) : <span className="small mut">Set by an administrator{r.system_id ? " or the system's ISSM" : ""}</span>}</td>
          </tr>))}</tbody>
      </table></div></div>
    </>
  );
}
