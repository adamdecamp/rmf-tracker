import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { postureMatrix } from "@/lib/posture";
import { Chip, KeyedSelect } from "@/components/ui";
import { families } from "@/lib/applicability";

export const metadata = { title: "Framework posture" };
const TONE: Record<string, string> = { Assessed: "ok", "In progress": "info", "Not assessed": "warn", "Not applicable": "", Undecided: "warn", "No decision": "" };

export default async function PosturePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const fam = families().find((f) => f.family === sp.family)?.family ?? "";
  const m = postureMatrix(u, { family: fam || undefined });
  return (
    <>
      <div className="head"><div><h1>Framework posture</h1><div className="sub">For the organization and each system you can see: whether each <Link href="/frameworks/profiles">framework profile</Link> applies (the <Link href="/frameworks/profiles/applicability">applicability</Link> decision in force) and the latest assessment, completed first, with its readiness. Readiness counts satisfied requirements against those in scope, from recorded results; it is not an audit opinion. Systems with no decision and no assessment are left out.</div></div></div>
      <form method="get" className="row small" style={{ gap: 8 }}>
        <label className="f">Profile<KeyedSelect name="family" defaultValue={fam}><option value="">All</option>{families().map((f) => <option key={f.family} value={f.family}>{f.title}</option>)}</KeyedSelect></label>
        <button className="sm auto">Show</button>
        <a className="btn sm" href={`/api/profiles/posture/csv${fam ? `?family=${encodeURIComponent(fam)}` : ""}`}>Download CSV</a>
      </form>
      {!m.families.length ? <div className="card"><p className="small mut" style={{ margin: 0 }}>No profile is loaded or decided yet.</p></div> :
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Scope</th>{m.families.map((f) => <th key={f.family} scope="col">{f.title}</th>)}</tr></thead>
        <tbody>{m.rows.map((r) => (
          <tr key={r.scope.id ?? 0}>
            <td>{r.scope.id ? <Link href={`/systems/${r.scope.id}`}>{r.scope.name}</Link> : <b>{r.scope.name}</b>}</td>
            {m.families.map((f) => { const c = r.cells.get(f.family)!; return (
              <td key={f.family} className="small">
                <Chip v={c.state} tone={TONE[c.state]} />
                {c.latest && <div><Link href={`/frameworks/profiles/assessments/${c.latest.id}`}>{c.latest.pct}%</Link> <span className="mut">({c.latest.satisfied} of {c.latest.inScope}{c.latest.notAssessed ? `, ${c.latest.notAssessed} not assessed` : ""}) · {c.latest.edition} · {c.latest.at}</span></div>}
                {c.history.length > 1 && <div className="mut" title="Completed assessments, oldest first">Trend: {c.history.map((h, i) => <span key={h.id}>{i ? " → " : ""}<Link href={`/frameworks/profiles/assessments/${h.id}`}>{h.pct}%</Link></span>)}</div>}
                {c.decision && <div className="mut">{c.decision}{c.from && c.from !== "this system" ? ` (from ${c.from})` : ""}</div>}
                {c.reassess && <div style={{ color: c.reassess.state === "Due soon" ? "var(--warn)" : "var(--bad)" }}>{c.reassess.state === "Never assessed" ? "No completed assessment" : `Reassessment ${c.reassess.state === "Overdue" ? "overdue since" : "due"} ${c.reassess.due}`} (every {c.reassess.months} months)</div>}
                {c.latest && c.decision === "Does not apply" && <div style={{ color: "var(--warn)" }}>Assessed though recorded as not applying</div>}
              </td>); })}
          </tr>))}</tbody>
      </table></div></div>}
    </>
  );
}
