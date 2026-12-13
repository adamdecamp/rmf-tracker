import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { statementQuality } from "@/lib/statement-quality";
import { ISSUES, MIN_LENGTH, DUPLICATE_AT, tally, type Issue } from "@/lib/statement-quality-core";
import { Chip, Flash } from "@/components/ui";

export const metadata = { title: "Statement quality" };

const SHOWN = 300;

export default async function StatementQuality({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const only = (sp.issue && sp.issue in ISSUES ? sp.issue : null) as Issue | null;
  const { checked, findings } = await statementQuality(sys.id);
  const t = tally(findings);
  const list = only ? findings.filter((f) => f.issues.includes(only)) : findings;
  const base = `/systems/${sys.id}/implement/quality`;
  return (
    <>
      <Flash sp={sp} />
      <p><Link href={`/systems/${sys.id}/implement`}>← Implement</Link></p>
      <div className="card">
        <h2>Statement quality</h2>
        <p className="small">
          {findings.length ? <><b>{findings.length}</b> of the {checked} statements this system writes itself need another look.</> : <>None of the {checked} statements this system writes itself has a common problem.</>}
          {" "}These are fixed rules, not AI: each is a prompt for the writer, not a verdict on the control. Fully inherited controls are the provider&apos;s and aren&apos;t checked; a missing statement is listed under package readiness instead.
        </p>
        {t.length > 0 && (
          <div className="actions small">
            {only ? <Link href={base}>All ({findings.length})</Link> : <b>All ({findings.length})</b>}
            {t.map((x) => x.issue === only ? <b key={x.issue}>{x.label} ({x.n})</b> : <Link key={x.issue} href={`${base}?issue=${x.issue}`}>{x.label} ({x.n})</Link>)}
          </div>
        )}
      </div>
      {list.length > 0 && (
        <div className="card tight">
          <table>
            <thead><tr><th scope="col">Control</th><th scope="col">What to look at</th><th scope="col">Statement</th></tr></thead>
            <tbody>{list.slice(0, SHOWN).map((f) => (
              <tr key={f.control_id}>
                <td className="nowrap"><Link href={`/systems/${sys.id}/controls/${f.control_id}`}>{f.label}</Link></td>
                <td>{f.issues.map((i) => <div key={i}><Chip v={ISSUES[i].label} tone="warn" /></div>)}</td>
                <td className="small">{f.statement ? (f.statement.length > 220 ? `${f.statement.slice(0, 220)}…` : f.statement) : <span className="mut">(blank)</span>}</td>
              </tr>
            ))}</tbody>
          </table>
          {list.length > SHOWN && <p className="small mut" style={{ padding: "0 16px" }}>Showing the first {SHOWN} of {list.length}.</p>}
        </div>
      )}
      <div className="card">
        <h2>The checks</h2>
        <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{(Object.keys(ISSUES) as Issue[]).map((i) => <li key={i}><b>{ISSUES[i].label}.</b> {ISSUES[i].why}</li>)}</ul>
        <p className="small mut" style={{ marginBottom: 0 }}>Too short means under {MIN_LENGTH} characters. Same text means the same statement on {DUPLICATE_AT} or more controls. Future tense is checked on controls marked Implemented or Alternative Implementation only, and only for planning words (“will be implemented”, “plans to”), not for behavior (“the system will lock the account”).</p>
      </div>
    </>
  );
}
