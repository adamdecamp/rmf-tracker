import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { profileReqs, assessable } from "@/lib/profiles";
import { assessmentById, resultsOf, scoreOf, compareResults, type PAssessment } from "@/lib/profile-assess";
import { Chip, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Compare assessments" };
const TONE: Record<string, string> = { Improved: "ok", Worsened: "bad", Changed: "warn", New: "info", Removed: "", Same: "" };
const SHOW = ["Differences", "All", "Improved", "Worsened", "Changed", "New", "Removed"] as const;

export default async function CompareAssessments({ params, searchParams }: { params: Promise<{ aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const a = assessmentById(u, Number((await params).aid));
  if (!a) notFound();
  // Other assessments of the same profile family and scope that the user can see, newest first.
  const others = all<{ id: number }>(`SELECT x.id FROM profile_assessments x JOIN profiles p ON p.id = x.profile_id WHERE p.family = ? AND x.system_id IS ? AND x.id <> ? ORDER BY COALESCE(x.completed_at, x.created_at) DESC, x.id DESC`, a.family, a.system_id, a.id)
    .map((x) => assessmentById(u, x.id)).filter((x): x is PAssessment => !!x);
  const b = others.find((x) => x.id === Number(sp.with)) ?? others.find((x) => x.id === a.carried_from) ?? others.find((x) => x.status === "Completed") ?? others[0] ?? null;
  const show = isOneOf(SHOW, sp.show) ? sp.show : "Differences";
  const back = `/frameworks/profiles/assessments/${a.id}`;
  if (!b) return (
    <>
      <div className="head"><div><h1>Compare: {a.name}</h1><div className="sub"><Link href={back}>Back to the assessment</Link></div></div></div>
      <div className="card"><p className="small mut" style={{ margin: 0 }}>There is no other assessment of {a.profile} for {a.system ?? "the organization"} that you can see to compare with.</p></div>
    </>
  );
  const sameEdition = a.profile_id === b.profile_id;
  const titles = new Map(profileReqs(a.profile_id).filter(assessable).map((r) => [r.ref, r.title || r.text.slice(0, 120)]));
  const cmp = compareResults(resultsOf(b.id).map((r) => ({ ref: r.req_ref, result: r.result })), resultsOf(a.id).map((r) => ({ ref: r.req_ref, result: r.result })));
  const rows = cmp.rows.filter((r) => show === "All" || (show === "Differences" ? r.change !== "Same" : r.change === show));
  const sa = scoreOf(a), sb = scoreOf(b);
  const q = (x: Record<string, string>) => `?${new URLSearchParams({ with: String(b.id), ...(show !== "Differences" ? { show } : {}), ...x })}`;
  return (
    <>
      <div className="head"><div><h1>Compare: {a.name}</h1><div className="sub">{a.profile} {a.edition} · {a.system ?? "Organization"} · <Link href={back}>Back to the assessment</Link></div></div></div>
      <form method="get" className="card row small" style={{ gap: 8 }}>
        <label className="f">Compare with (earlier)<KeyedSelect name="with" defaultValue={String(b.id)}>{others.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.edition} · {x.status}{x.completed_at ? ` ${x.completed_at.slice(0, 10)}` : ""}</option>)}</KeyedSelect></label>
        <label className="f">Show<KeyedSelect name="show" defaultValue={show}>{SHOW.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <button className="sm auto">Compare</button>
      </form>
      {!sameEdition && <div className="flash" role="status">These are different editions ({b.edition} and {a.edition}), matched by requirement identifier: a requirement renumbered or reworded between editions shows as removed and new, or as changed though its text differs. See the profile&apos;s <Link href={`/frameworks/profiles/${a.profile_id}/changes`}>edition changes</Link>.</div>}
      <div className="grid g4">
        <Kpi l="Improved" v={cmp.summary.improved} />
        <Kpi l="Worsened" v={cmp.summary.worsened} />
        <Kpi l="Other changes" v={cmp.summary.changed + cmp.summary.added + cmp.summary.removed} h={`${cmp.summary.changed} changed, ${cmp.summary.added} new, ${cmp.summary.removed} removed`} />
        <Kpi l="Readiness" v={`${sb.pct ?? "—"}% → ${sa.pct ?? "—"}%`} h={`${sb.satisfied} → ${sa.satisfied} satisfied`} />
      </div>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Requirement</th><th scope="col">{b.name}{b.completed_at ? ` (${b.completed_at.slice(0, 10)})` : ` (${b.status.toLowerCase()})`}</th><th scope="col">{a.name}{a.completed_at ? ` (${a.completed_at.slice(0, 10)})` : ` (${a.status.toLowerCase()})`}</th><th scope="col">Change</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.ref}><td><b className="mono">{r.ref}</b> <span className="small">{titles.get(r.ref) ?? ""}</span></td><td className="small">{r.before ?? "—"}</td><td className="small">{r.after ?? "—"}</td><td>{r.change === "Same" ? <span className="small mut">Same</span> : <Chip v={r.change} tone={TONE[r.change]} />}</td></tr>))}
          {!rows.length && <tr><td colSpan={4} className="small mut">Nothing to show. <Link href={q({ show: "All" })}>Show all requirements</Link></td></tr>}</tbody>
      </table></div></div>
    </>
  );
}
