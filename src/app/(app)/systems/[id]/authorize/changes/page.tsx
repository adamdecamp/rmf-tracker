import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { q } from "@/lib/db";
import { compare, baselinesFor, latestDecision } from "@/lib/ato-baseline";
import { AREA_LABELS, ordered, summarize, type Area, type Change } from "@/lib/ato-baseline-core";
import { recordAtoBaseline } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate } from "@/components/ui";

export const metadata = { title: "Changes since authorization" };

/** Rows shown per area before the rest are left to the CSV. */
const SHOWN = 200;

function Fields({ c }: { c: Change }) {
  if (c.kind !== "changed") return <span className="mut">{c.kind === "added" ? "Not in the baseline" : "No longer in the records"}</span>;
  return (
    <>{c.fields.map((f) => f.long ? (
      <details key={f.field} className="small"><summary>{f.field} changed</summary>
        <div><b>Then:</b> <span style={{ whiteSpace: "pre-wrap" }}>{f.before || "(blank)"}</span></div>
        <div><b>Now:</b> <span style={{ whiteSpace: "pre-wrap" }}>{f.after || "(blank)"}</span></div>
      </details>
    ) : (
      <div key={f.field} className="small"><b>{f.field}:</b> {f.before || "(blank)"} → {f.after || "(blank)"}</div>
    ))}</>
  );
}

export default async function ChangesSinceAuthorization({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const base = `/systems/${sys.id}/authorize/changes`;
  const pick = Number(sp.b) || undefined;
  const reviewOnly = sp.show === "review";
  const [cmp, rows, latest] = await Promise.all([compare(sys.id, pick), baselinesFor(sys.id), latestDecision(sys.id)]);
  const canRecord = can(["AO", "AODR", "ISSM"]) && !!latest && !latest.baseline_id && latest.decision !== "DATO";
  const record = canRecord && (
    <form action={recordAtoBaseline} className="card">
      <Back to={base} /><Hidden name="system_id" value={sys.id} />
      <h2>Record the baseline now</h2>
      <p className="small">The {latest!.decision} of {fmtDate(latest!.decision_date)} has no baseline (it was made before RAMP kept them, or imported from eMASS), so there is nothing to compare with yet. Recording one now keeps today&apos;s records as the baseline for this decision. It is marked as recorded late: changes made between the decision and today won&apos;t be listed.</p>
      <button className="pri">Record the baseline now</button>
    </form>
  );

  if (!cmp) {
    return (
      <>
        <Flash sp={sp} />
        <p><Link href={`/systems/${sys.id}/authorize`}>← Authorize</Link></p>
        <div className="card">
          <h2>Changes since authorization</h2>
          <p className="small">When the AO records an authorization decision, RAMP keeps a copy of what was authorized: the system description and boundary, categorization, registration profile, controls and statements, inventory, interconnections, ports and services, external providers and the open POA&amp;M. This page then lists every change since, and marks the ones that commonly need a security impact analysis.</p>
          {!latest && <p className="small mut">This system has no authorization decision yet.</p>}
        </div>
        {record}
      </>
    );
  }

  const { row, changes } = cmp;
  const sum = summarize(changes);
  const shown = reviewOnly ? changes.filter((c) => c.review) : changes;
  const crs = await q.get<{ n: number; open: number }>(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('Proposed', 'Analyzed', 'Approved') THEN 1 ELSE 0 END) AS open FROM change_requests WHERE system_id = ? AND substr(created_at, 1, 10) >= ?",
    sys.id, row.decision_date);
  const csvHref = `/api/systems/${sys.id}/ato-changes${pick ? `?b=${row.id}` : ""}`;
  const q2 = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ b: pick ? String(row.id) : undefined, show: reviewOnly ? "review" : undefined, ...o }).filter(([, v]) => v) as [string, string][]);
    return p.size ? `${base}?${p}` : base;
  };
  return (
    <>
      <Flash sp={sp} />
      <p><Link href={`/systems/${sys.id}/authorize`}>← Authorize</Link></p>
      <div className="card">
        <h2>Changes since authorization</h2>
        <p className="small">
          Compared with what was authorized by the <b>{row.decision}</b> of <b>{fmtDate(row.decision_date)}</b>
          {row.recorded_late ? <> (baseline recorded late, on {fmtDate(row.taken_at)}{row.taken_by_name ? ` by ${row.taken_by_name}` : ""}: changes before then aren&apos;t listed)</> : null}.
          {" "}Marked changes are the kinds that commonly need a security impact analysis (SP 800-37 Task M-2, CM-4). The marks are prompts for the change board, not decisions.
        </p>
        {!cmp.base && <p className="small" role="alert">This baseline can no longer be read (it was removed in a spillage cleanup). Changes are listed from the next decision on.</p>}
        <p className="small mut">Baseline SHA-256 <code>{row.sha256}</code></p>
        <div className="actions">
          {cmp.base && <a className="btn" href={csvHref}>Download CSV</a>}
          <Link className="btn" href={`/systems/${sys.id}/monitor#change`}>Change requests</Link>
          {reviewOnly ? <Link href={q2({ show: undefined })}>Show all changes</Link> : <Link href={q2({ show: "review" })}>Show only marked changes</Link>}
        </div>
      </div>
      {cmp.base && (
        <div className="grid g4">
          <Kpi l="Changes since authorization" v={sum.total} />
          <Kpi l="Marked for impact analysis" v={sum.review} h={sum.review ? "Commonly need a security impact analysis" : "None of the usual triggers"} />
          <Kpi l="Change requests since" v={crs?.n ?? 0} h={`${crs?.open ?? 0} not yet implemented`} />
          <Kpi l="Areas changed" v={sum.byArea.length} h={sum.byArea.map((a) => a.label).slice(0, 3).join(", ") || undefined} />
        </div>
      )}
      {cmp.base && !shown.length && <div className="card"><div className="empty">{reviewOnly ? "No marked changes since authorization." : "Nothing has changed since authorization."}</div></div>}
      {(Object.keys(AREA_LABELS) as Area[]).map((area) => {
        const list = ordered(shown.filter((c) => c.area === area));
        if (!list.length) return null;
        const a = sum.byArea.find((x) => x.area === area)!;
        return (
          <div className="card tight" key={area} id={area}>
            <h2>{AREA_LABELS[area]} <span className="mut small">{a.total} change{a.total === 1 ? "" : "s"}{a.review ? `, ${a.review} marked` : ""}</span></h2>
            <table>
              <thead><tr><th scope="col">Record</th><th scope="col">What changed</th><th scope="col">Impact analysis</th></tr></thead>
              <tbody>{list.slice(0, SHOWN).map((c) => (
                <tr key={`${c.kind}:${c.key}`}>
                  <td><Chip v={c.kind === "added" ? "Added" : c.kind === "removed" ? "Removed" : "Changed"} tone={c.kind === "removed" ? "warn" : c.kind === "added" ? "info" : undefined} /> {area === "controls" ? <Link href={`/systems/${sys.id}/controls/${c.key}`}>{c.label}</Link> : area === "poam" ? <Link href={`/systems/${sys.id}/poam/${c.key}`}>{c.label}</Link> : c.label}</td>
                  <td><Fields c={c} /></td>
                  <td className="small">{c.review ? <><Chip v="Review" tone="warn" /> {c.review}</> : <span className="mut">—</span>}</td>
                </tr>
              ))}</tbody>
            </table>
            {list.length > SHOWN && <p className="small mut" style={{ padding: "0 16px" }}>{list.length - SHOWN} more in the CSV.</p>}
          </div>
        );
      })}
      {rows.length > 1 && (
        <div className="card">
          <h2>Earlier baselines</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{rows.map((r) => (
            <li key={r.id}>{r.id === row.id ? <b>{r.decision} of {fmtDate(r.decision_date)} (shown)</b> : <Link href={`${base}?b=${r.id}`}>{r.decision} of {fmtDate(r.decision_date)}</Link>}{r.recorded_late ? " · recorded late" : ""}</li>
          ))}</ul>
        </div>
      )}
      {record}
    </>
  );
}
