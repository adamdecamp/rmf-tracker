import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { orgPoamItems, sources, readFilter, applyFilter, summarize, bySystem, late, age, isOpen, SEV_ORDER } from "@/lib/poam-org";
import { unitTree } from "@/lib/orgs";
import { remediationTimelines } from "@/lib/remediation";
import { beyondTimeline } from "@/lib/remediation-core";
import { poamAcceptance, acceptanceNeedsAction, acceptanceLabel, acceptanceTone } from "@/lib/poam-accept-core";
import { Chip, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "POA&M (all systems)" };
const SHOW = 300;

export default async function OrgPoam({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const unit = Number(sp.unit) || null;
  const today = new Date().toISOString().slice(0, 10);
  const all = orgPoamItems(u, unit);
  const f = readFilter(sp);
  const tl = remediationTimelines();
  const rows = applyFilter(all, f, today, tl);
  const s = summarize(all, today, tl);
  const sys = bySystem(all, today);
  const tree = unitTree();
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["ok", "err"].includes(k))).toString();
  const maxBucket = Math.max(1, ...s.aging.map((b) => b.n));
  const systems = [...new Map(all.map((i) => [i.system_id, i.acronym || i.system])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <>
      <div className="head">
        <div><h1>POA&amp;M across systems</h1><div className="sub">Every weakness on the systems you can see, in one list (PM-4, CA-5)</div></div>
        <a className="btn" href={`/api/poam${qs ? `?${qs}` : ""}`}>Download CSV</a>
      </div>
      <div className="grid g4">
        <Kpi l="Open items" v={s.open} h={`${s.high} high or very high · ${s.accepted} risk accepted, ${s.acceptanceAction} of them expired, expiring or with no expiry`} />
        <Kpi l="Past scheduled completion" v={<span style={{ color: s.late ? "var(--bad)" : undefined }}>{s.late}</span>} h={`${s.dueIn30} more due within 30 days · ${s.beyond} scheduled beyond the remediation timeline`} />
        <Kpi l="Median age (days)" v={s.medianAge ?? "—"} h={s.oldest != null ? `Oldest open item: ${s.oldest} days` : "No open items"} />
        <Kpi l="Without milestones" v={s.noMilestones} h={`Open items with no milestones planned · ${s.msOverdue} with a milestone overdue`} />
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>How long open items have been open</h2>
          <table className="small"><thead className="sr-only"><tr><th scope="col">Age</th><th scope="col">Items</th></tr></thead><tbody>{s.aging.map((b) => (
            <tr key={b.label}><td className="nowrap" style={{ width: 110 }}>{b.label}</td><td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><div aria-hidden style={{ height: 12, width: `${(b.n / maxBucket) * 100}%`, minWidth: b.n ? 4 : 0, background: b.label === "Over a year" ? "var(--bad)" : "var(--pri)", borderRadius: 3 }} /><span>{b.n}</span></div></td></tr>
          ))}</tbody></table>
        </div>
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>By system</h2>
          <table className="small">
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Open</th><th scope="col" className="num">Late</th><th scope="col" className="num">High</th></tr></thead>
            <tbody>{sys.slice(0, 12).map((r) => (
              <tr key={r.system_id}><td><Link href={`/poam?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(qs)), system: String(r.system_id) })}`}>{r.acronym || r.system}</Link></td>
                <td className="num">{r.open}</td><td className="num" style={{ color: r.late ? "var(--bad)" : undefined }}>{r.late}</td><td className="num">{r.high}</td></tr>
            ))}</tbody>
          </table>
          {sys.length > 12 && <p className="small mut" style={{ padding: "0 12px" }}>…and {sys.length - 12} more systems.</p>}
        </div>
      </div>
      <form method="get" className="card noprint">
        <div className="row">
          {tree.length > 0 && <label className="f">Organization unit<KeyedSelect name="unit" defaultValue={unit ?? ""}><option value="">All units</option>{tree.map((t) => <option key={t.id} value={t.id}>{"  ".repeat(t.depth)}{t.name}</option>)}</KeyedSelect></label>}
          <label className="f">System<KeyedSelect name="system" defaultValue={f.system ?? ""}><option value="">All systems</option>{systems.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</KeyedSelect></label>
          <label className="f">Status<KeyedSelect name="status" defaultValue={f.status}><option value="open">Open and ongoing</option><option value="accepted">Risk accepted</option><option value="closed">Completed or closed</option><option value="all">All</option></KeyedSelect></label>
          <label className="f">Severity at least<KeyedSelect name="sev" defaultValue={f.minSeverity}><option value="">Any</option>{SEV_ORDER.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
          <label className="f">Source<KeyedSelect name="source" defaultValue={f.source}><option value="">Any</option>{sources(all).map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        </div>
        <div className="row">
          <label className="f">Due within<KeyedSelect name="due" defaultValue={f.dueWithin ?? ""}><option value="">Any time</option><option value="30">30 days</option><option value="60">60 days</option><option value="90">90 days</option></KeyedSelect></label>
          <label className="f">Sort by<KeyedSelect name="sort" defaultValue={f.sort}><option value="due">Scheduled completion</option><option value="severity">Severity</option><option value="age">Oldest first</option><option value="system">System</option></KeyedSelect></label>
          <label className="f">Contains<input name="q" defaultValue={f.q} placeholder="Weakness, control, POC" /></label>
          <label className="chk auto"><input type="checkbox" name="overdue" value="1" defaultChecked={f.overdue} /> Past due only</label>
          <label className="chk auto"><input type="checkbox" name="beyond" value="1" defaultChecked={f.beyond} /> Beyond the remediation timeline</label>
          <label className="chk auto"><input type="checkbox" name="ms" value="1" defaultChecked={f.msOverdue} /> Milestone overdue</label>
          <label className="chk auto"><input type="checkbox" name="acc" value="1" defaultChecked={f.acceptance} /> Risk acceptance expired, expiring or without an expiry</label>
          <button className="auto pri" style={{ marginBottom: 10 }}>Apply</button>
          {qs && <Link className="btn auto" style={{ marginBottom: 10 }} href="/poam">Clear</Link>}
        </div>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">System</th><th scope="col">Item</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">Scheduled</th><th scope="col" className="num">Days open</th><th scope="col">Milestones</th></tr></thead>
          <tbody>{rows.slice(0, SHOW).map((i) => (
            <tr key={i.id}>
              <td className="small"><Link href={`/systems/${i.system_id}/poam`}>{i.acronym || i.system}</Link></td>
              <td><Link href={`/systems/${i.system_id}/poam/${i.id}`}>#{i.id} {i.weakness.length > 110 ? i.weakness.slice(0, 110) + "…" : i.weakness}</Link><div className="small mut">{[i.control, i.source, i.poc].filter(Boolean).join(" · ")}</div></td>
              <td><Chip v={i.severity} /></td>
              <td><Chip v={i.status} />{(() => { const a = poamAcceptance(i, today); return a && acceptanceNeedsAction(a) ? <div title={i.acceptance_expires ? `Expires ${i.acceptance_expires}` : undefined}><Chip v={acceptanceLabel(a)} tone={acceptanceTone(a)} /></div> : null; })()}</td>
              <td className="small nowrap" style={{ color: late(i, today) ? "var(--bad)" : undefined }}>{i.scheduled_completion ?? "—"}{late(i, today) && <div>past due</div>}{(() => { const b = beyondTimeline(i, tl); return b ? <div style={{ color: "var(--warn)" }}>{b} days beyond timeline</div> : null; })()}</td>
              <td className="num small">{age(i, today)}</td>
              <td className="small nowrap">{i.milestones ? `${i.milestones_done}/${i.milestones}` : <span className="mut">none</span>}{isOpen(i.status) && !!i.milestones_overdue && <div style={{ color: "var(--warn)" }}>{i.milestones_overdue} overdue</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length && <div className="empty">No POA&amp;M items match.</div>}
        {rows.length > SHOW && <p className="small mut" style={{ padding: "0 12px 10px" }}>Showing {SHOW} of {rows.length}; download the CSV for all of them.</p>}
      </div>
    </>
  );
}
