import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { changesFor, changeById, affectedControls, needsAo, nextStep } from "@/lib/changes";
import { controlAcronym } from "@/lib/emass-core";
import { withRev } from "@/lib/rev";
import { highWater } from "@/lib/rmf";
import { PrintButton } from "@/components/PrintButton";
import { fmtDate } from "@/components/ui";

export const metadata = { title: "Security impact analysis" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/** Security impact analysis (CM-4) for one change, as the change control board and the AO file it (RMF task M-1). */
export default async function Sia({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const list = changesFor(sys.id);
  const c = sp.change ? changeById(sys.id, Number(sp.change)) : list[0] ? changeById(sys.id, list[0].id) : null;
  if (!c) return <div className="card empty">No changes recorded. Request one on the Monitor step.</div>;
  const ids = affectedControls(c.affected_controls);
  const controls = ids.length
    ? all<{ id: string; label: string; title: string }>(`SELECT id, label, title FROM controls WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY family_id, sort_id`, ...ids.map((x) => withRev(sys.control_rev, x)))
    : [];
  const queued = all<{ label: string; title: string }>("SELECT c.label, c.title FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.reassess_change_id = ? ORDER BY c.family_id, c.sort_id", sys.id, c.id);
  const trail = all<{ at: string; username: string | null; action: string }>("SELECT at, username, action FROM audit_log WHERE system_id = ? AND entity = 'change' AND entity_id = ? ORDER BY id", sys.id, String(c.id));
  const impact = highWater(sys.conf, sys.integ, sys.avail);
  const ao = needsAo(c);
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <Link className="btn sm" href={`/systems/${sys.id}/monitor?change=${c.id}#change`}>Open the change</Link>
        {list.length > 1 && <span className="small">Other changes: {list.filter((x) => x.id !== c.id).slice(0, 12).map((x) => <Link key={x.id} href={`?change=${x.id}`} style={{ marginRight: 8 }}>#{x.id}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Security Impact Analysis</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · Change #{c.id}: {c.title} · {impact ? `FIPS 199 ${impact}` : "not yet categorized"}</p>

      <h2>1. Proposed change</h2>
      <table className="small" style={{ maxWidth: 820 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 220 }}>Requested</th><td>{fmtDate(c.created_at)} by {c.requester ?? "unknown"}</td></tr>
          <tr><th scope="row">Kind</th><td>{c.emergency ? "Emergency change: may be implemented before approval, then approved after the fact" : "Normal change: approved before it is implemented"}</td></tr>
          <tr><th scope="row">Status</th><td>{c.status}{nextStep(c) ? `; next: ${nextStep(c)}` : ""}</td></tr>
        </tbody>
      </table>
      {c.description ? <p style={pre}>{c.description}</p> : <p className="mut">No description recorded.</p>}

      <h2>2. Security impact analysis (CM-4)</h2>
      {c.analyzed_at ? <>
        <p>Security impact: <b>{c.security_impact}</b>. Analyzed {fmtDate(c.analyzed_at)} by {c.analyst ?? "unknown"}.</p>
        <p style={pre}>{c.analysis}</p>
      </> : <p className="mut">Not analyzed yet. A change needs its security impact analyzed before it is decided.</p>}
      <h3>Controls affected</h3>
      {controls.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Title</th></tr></thead>
        <tbody>{controls.map((x) => <tr key={x.id}><td className="nowrap mono">{controlAcronym(x.id)}</td><td>{x.title}</td></tr>)}</tbody></table></div>
        : <p className="small mut">{c.affected_controls.trim() ? `Recorded as: ${c.affected_controls}` : "None named."}</p>}
      {queued.length > 0 && <p className="small">Queued for reassessment because of this change: {queued.map((q) => q.label).join(", ")}.</p>}

      <h2>3. Reauthorization and decision authority</h2>
      <p>{c.reauth_required ? <b>The analysis found that this change needs reauthorization.</b> : "The analysis did not find that this change needs reauthorization."}{" "}
        {ao ? "Because the impact is High or reauthorization is needed, the authorizing official (or AODR) decides it." : "The change control board (the ISSM or system owner) decides it."}</p>

      <h2>4. Decision</h2>
      {c.decided_at ? <p>{c.status === "Rejected" ? "Rejected" : "Approved"} {fmtDate(c.decided_at)} by {c.decider ?? "unknown"}.{c.decision_note && <> Note: <span style={pre}>{c.decision_note}</span></>}</p> : <p className="mut">Not decided yet.</p>}

      <h2>5. Implementation and verification</h2>
      <p>{c.implemented_at ? `Implemented ${fmtDate(c.implemented_at)} by ${c.implementer ?? "unknown"}.` : "Not implemented yet."} {c.verified_at ? `Verified ${fmtDate(c.verified_at)} by ${c.verifier ?? "unknown"}.` : "Not verified yet."}</p>

      <h2>6. Record of actions</h2>
      {trail.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th></tr></thead>
        <tbody>{trail.map((t, i) => <tr key={i}><td className="nowrap">{fmtDate(t.at)}</td><td>{t.username ?? "—"}</td><td>{t.action}</td></tr>)}</tbody></table></div>
        : <p className="small mut">No audit entries found for this change.</p>}

      <h2>7. Approval</h2>
      <table className="small" style={{ maxWidth: 640 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 220 }}>Security impact analyst</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">{ao ? "Authorizing official" : "Change control board chair"}</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Date</th><td style={{ height: 36 }} /></tr>
        </tbody>
      </table>
    </div>
  );
}
