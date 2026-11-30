import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { applicability, families, mayDecide, stateOf, DECISIONS } from "@/lib/applicability";
import { profileAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Framework applicability" };
const TONE: Record<string, string> = { Applies: "ok", "Does not apply": "", "Under review": "warn" };

export default async function ApplicabilityPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const fams = families(), fam = fams.find((f) => f.family === sp.family)?.family ?? "";
  const rows = applicability(u).filter((r) => !fam || r.family === fam);
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => mayDecide(u, s.id));
  const canOrg = mayDecide(u, null), back = `/frameworks/profiles/applicability${fam ? `?family=${encodeURIComponent(fam)}` : ""}`;
  return (
    <>
      <div className="head"><div><h1>Framework applicability</h1><div className="sub">Which <Link href="/frameworks/profiles">framework profiles</Link> apply to each system and to the organization, as decided by people, with the reason. Decided per family; the edition is chosen when an assessment starts. An assessment can&apos;t start where a profile is recorded as not applying.</div></div></div>
      <Flash sp={sp} />
      <form method="get" className="row small" style={{ gap: 8 }}>
        <label className="f">Profile<KeyedSelect name="family" defaultValue={fam}><option value="">All</option>{fams.map((f) => <option key={f.family} value={f.family}>{f.title}{f.loaded ? "" : " (not loaded)"}</option>)}</KeyedSelect></label>
        <button className="sm auto">Show</button>
        <a className="btn sm" href={`/api/profiles/applicability/csv${fam ? `?family=${encodeURIComponent(fam)}` : ""}`}>Download CSV</a>
      </form>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Profile</th><th scope="col">Scope</th><th scope="col">Decision</th><th scope="col">Why</th><th scope="col">Decided</th></tr></thead>
        <tbody>{rows.length === 0 ? <tr><td colSpan={5} className="small mut">No decisions recorded{fam ? " for this profile" : ""}. Until one is, nothing says whether a profile applies.</td></tr> : rows.map((r) => { const st = stateOf(r); return (
          <tr key={r.id}>
            <td>{r.title}<div className="small mut mono">{r.family}</div></td>
            <td>{r.system_id ? <Link href={`/systems/${r.system_id}`}>{r.system}</Link> : "Organization"}</td>
            <td><Chip v={r.decision} tone={TONE[r.decision]} /> <Chip v={st.label} tone={st.tone} />{r.assessments > 0 && <div className="small mut">{r.assessments} assessment(s)</div>}</td>
            <td className="small">{r.rationale || <span className="mut">Not given</span>}{r.source && <div className="mut">Source: {r.source}</div>}</td>
            <td className="small nowrap">{r.decided_by ?? "?"}<div className="mut">{r.decided_at.slice(0, 10)}{r.review_by ? ` · review by ${r.review_by}` : ""}</div></td>
          </tr>); })}</tbody>
      </table></div></div>
      {(canOrg || systems.length > 0) && (
        <form action={profileAction} className="card">
          <Back to={back} /><Hidden name="op" value="applicability" />
          <h2>Record a decision</h2>
          <p className="small mut" style={{ marginTop: 0 }}>A new decision for the same profile and scope replaces the old one; the audit log keeps both.</p>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Profile"><KeyedSelect name="family" required defaultValue={fam}>{[<option key="" value="" disabled>Choose…</option>, ...fams.map((f) => <option key={f.family} value={f.family}>{f.title}</option>)]}</KeyedSelect></Field>
            <Field label="Scope"><KeyedSelect name="system_id" defaultValue={canOrg ? "" : String(systems[0]?.id ?? "")}>{canOrg && <option value="">Organization</option>}{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></Field>
            <Field label="Decision"><KeyedSelect name="decision" defaultValue="Under review">{DECISIONS.map((d) => <option key={d}>{d}</option>)}</KeyedSelect></Field>
            <Field label="Source" hint="Contract, regulation, customer or policy"><input name="source" maxLength={300} /></Field>
            <Field label="Review by"><input type="date" name="review_by" /></Field>
          </div>
          <Field label="Rationale" hint="Needed unless under review"><textarea name="rationale" rows={2} maxLength={2000} /></Field>
          <button className="pri">Record decision</button>
        </form>
      )}
    </>
  );
}
