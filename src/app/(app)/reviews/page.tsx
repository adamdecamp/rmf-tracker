import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { reviewsAcross, reviewFilterOf, reviewMatches, byActivity, activityOf, activityName, REVIEW_FILTERS, DUE_SOON_DAYS } from "@/lib/reviews";
import { controlAcronym } from "@/lib/emass-core";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "Recurring reviews (all systems)" };
export const dynamic = "force-dynamic";

const TONE: Record<string, string> = { Overdue: "bad", "Due soon": "warn", Current: "ok" };

export default async function ReviewsAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = reviewFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const inUnit = reviewsAcross(u).filter((r) => !under || under.has(r.system_id));
  const activities = byActivity(inUnit.map((r) => ({ template_key: r.template_key, state: r.state.state, lastOutcome: r.lastOutcome })));
  const act = sp.activity && activities.some((a) => a.key === sp.activity) ? sp.activity : "";
  const all = inUnit.filter((r) => !act || activityOf(r) === act);
  const m = (r: (typeof all)[number], k: Parameters<typeof reviewMatches>[1]) => reviewMatches({ state: r.state.state, lastOutcome: r.lastOutcome }, k);
  const rows = all.filter((r) => m(r, show));
  const qs = (o: { show?: string; activity?: string }) => {
    const p = new URLSearchParams(), s = o.show ?? show, a = o.activity ?? act;
    if (s !== "attention") p.set("show", s); if (a) p.set("activity", a); if (unit) p.set("unit", String(unit));
    const q = p.toString(); return q ? `?${q}` : "";
  };
  const overdue = all.filter((r) => r.state.state === "Overdue");
  return (
    <>
      <div className="head"><div><h1>Recurring reviews</h1><div className="sub">The annual tests, reviews and checks (CA-2, CP-4, IR-3, AC-2, AT-2, CA-8 and the others each system tracks) on every system you can see, soonest due first. Each system keeps its own under its Reviews tab.</div></div></div>
      <UnitFilter unit={unit} keep={{ ...(show === "attention" ? {} : { show }), ...(act ? { activity: act } : {}) }} />
      <div className="grid g4">
        <Kpi l="Overdue" v={overdue.length} h={`On ${new Set(overdue.map((r) => r.system_id)).size} system(s)`} />
        <Kpi l={`Due within ${DUE_SOON_DAYS} days`} v={all.filter((r) => r.state.state === "Due soon").length} />
        <Kpi l="Last not completed" v={all.filter((r) => r.lastOutcome === "Not completed").length} h="The last time it was due, it wasn't done" />
        <Kpi l="Tracked" v={all.length} h={`On ${new Set(all.map((r) => r.system_id)).size} system(s)`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show reviews" style={{ marginBottom: 8 }}>
          {REVIEW_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/reviews${qs({ show: k })}`}>{label} ({all.filter((r) => m(r, k)).length})</Link>
          ))}
          <a className="btn sm" href={`/api/reviews/csv${qs({})}`}>Download CSV</a>
        </nav>
        {act && <p className="small">Showing <b>{activityName(act)}</b> only. <Link href={`/reviews${qs({ activity: "" })}`}>Show every activity</Link></p>}
        {rows.length === 0 ? <p className="small mut">No reviews match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Activity</th><th scope="col">Every</th><th scope="col">Owner</th><th scope="col">Due</th><th scope="col">Last done</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/systems/${r.system_id}/reviews`}>{r.acronym || r.system}</Link></td>
                <td>{r.title}{r.control_id && <div className="small mut">{controlAcronym(r.control_id)}</div>}</td>
                <td className="small nowrap">{r.months} month{r.months === 1 ? "" : "s"}</td>
                <td className="small">{r.owner_role}</td>
                <td><Chip v={r.state.state} tone={TONE[r.state.state]} /><div className="small mut">{r.state.due}{r.state.days < 0 ? ` (${-r.state.days} days ago)` : ""}</div></td>
                <td className="small">{r.lastOn ?? <span className="mut">Never recorded</span>}{r.lastOutcome && <div className={r.lastOutcome === "Not completed" ? "" : "mut"} style={r.lastOutcome === "Not completed" ? { color: "var(--bad)" } : undefined}>{r.lastOutcome}</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      <div className="card tight">
        <h2 style={{ padding: "10px 12px 0" }}>By activity</h2>
        <table>
          <thead><tr><th scope="col">Activity</th><th scope="col" className="num">Systems tracking it</th><th scope="col" className="num">Overdue</th><th scope="col" className="num">Due soon</th></tr></thead>
          <tbody>{activities.map((a) => (
            <tr key={a.key}>
              <td><Link href={`/reviews${qs({ activity: a.key, show: "all" })}`}>{a.name}</Link></td>
              <td className="num">{a.tracked}</td>
              <td className="num">{a.overdue ? <b style={{ color: "var(--bad)" }}>{a.overdue}</b> : 0}</td>
              <td className="num">{a.soon}</td>
            </tr>
          ))}</tbody>
        </table>
        {!activities.length && <div className="empty">No recurring reviews are tracked on the systems you can see.</div>}
      </div>
    </>
  );
}
