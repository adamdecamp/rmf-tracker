import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canViewPosture, postureReport, postureHistory, figure, freshness, change, postureTargets, checkTarget, remarkOn, signatureState, trustedKeyMap, fingerprintText, safeDirective, dirOrgState, type PostureMetric, type PostureDirective } from "@/lib/posture-report";
import { MODULES } from "@/lib/modules-core";
import { postureReportAction, postureKeyAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

export const metadata = { title: "Posture report" };
export const dynamic = "force-dynamic";

const HIST: [string, string][] = [["authorized", "Current authorization"], ["expired", "Expired"], ["poam_late", "Late POA&M"], ["cat1_open", "CAT I open"], ["kev_overdue", "KEV past due"]];
const short = (m: PostureMetric | null) => (!m ? "—" : m.of !== undefined ? (m.of ? `${Math.round((m.value / m.of) * 100)}%` : "—") : String(m.value));
const share = (m: PostureMetric) => (m.of !== undefined ? `${m.value} of ${m.of}${m.of ? ` (${Math.round((m.value / m.of) * 100)}%)` : ""}` : String(m.value));

/** One organization's posture report as received, with each figure's change since its previous report. */
export default async function PostureReportPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const r = postureReport(Number((await params).id));
  if (!r) notFound();
  const rep = r.report, today = new Date().toISOString().slice(0, 10), f = freshness(rep.as_of, today);
  const targets = postureTargets(), hasTargets = Object.keys(targets).length > 0;
  const sig = signatureState(rep, trustedKeyMap());
  const hasCtl = !!rep.systems?.some((x) => x.controls), hasFw = !!rep.systems?.some((x) => x.frameworks?.length);
  const hist = postureHistory(r), idx = hist.findIndex((h) => h.id === r.id), prev = hist[idx + 1] ?? null;
  return (
    <div style={{ maxWidth: 1100 }}>
      <p className="small"><Link href="/posture-reports">← Reported posture</Link></p>
      {rep.classification && <div className="note small"><b>Marked by the producer:</b> {rep.classification}</div>}
      <div className="head"><div><h1>{rep.organization}{rep.unit && <span className="mut" style={{ fontWeight: 400 }}> · {rep.unit}</span>}</h1>
        <div className="sub">As of {rep.as_of.slice(0, 16).replace("T", " ")} UTC <Chip v={`${f.state}, ${f.days} days old`} tone={f.tone} /> · produced by {rep.produced_by} · {rep.systems_count} system(s){rep.fisma_only ? ", FISMA-reportable only" : ""} · received {r.received_at.slice(0, 16)} UTC by {r.received_by_name ?? "unknown"}{r.filename && ` (${r.filename})`}{r.came_through && <> · <b>passed on by {r.came_through}</b></>}</div></div></div>
      <div className="card small">
        <p style={{ margin: 0 }}><b>Needs attention:</b> {rep.attention.red} red item(s) on {rep.attention.systems_red} system(s), {rep.attention.amber} amber.{prev ? <> Compared with the report of {prev.as_of.slice(0, 10)}.</> : " The first report from this organization."}</p>
        <p style={{ margin: "4px 0 0" }}><b>Modules in use there:</b> {rep.modules.map((id) => MODULES.find((m) => m.id === id)?.name ?? id).join(", ") || "only the core"}.</p>
        {rep.includes?.length ? <p style={{ margin: "4px 0 0" }}><b>Passes on</b> the latest reports it received from {rep.includes.map((x) => `${x.organization}${x.unit ? ` (${x.unit})` : ""}, ${x.as_of.slice(0, 10)}`).join("; ")}; each is kept as a report of its own.</p> : null}
        {rep.remarks?.figures && <p style={{ margin: "4px 0 0" }}><b>Remarks</b> on {Object.keys(rep.remarks.figures).length} figure(s), shown beside them below.</p>}
        <div style={{ margin: "4px 0 0" }}><b>Signature:</b> <Chip v={sig.state === "Trusted" ? `Signed by a key trusted for ${sig.registeredTo}` : sig.state === "Unsigned" ? "Unsigned" : sig.state === "Unregistered key" ? "Signed by a key not trusted here" : `Signed by the key trusted for ${sig.registeredTo}, not ${rep.organization}`} tone={sig.tone} />
          {sig.fingerprint && <> <span className="mono">{fingerprintText(sig.fingerprint)}</span> ({rep.signature!.alg}; verified on import)</>}
          {sig.state === "Unsigned" && <span className="mut"> Only the checksum vouches for this file: it shows the file wasn&apos;t changed, not who produced it.</span>}
          {sig.state === "Unregistered key" && !!u.is_admin && <form action={postureKeyAction} className="actions noprint" style={{ marginTop: 4 }}>
            <Back to={`/posture-reports/${r.id}`} /><Hidden name="op" value="trust_report" /><Hidden name="id" value={r.id} />
            <span className="small">Confirm this fingerprint with {rep.organization} by phone or in person first.</span><button className="sm">Trust this key for {rep.organization}</button>
          </form>}</div>
        <p className="mono mut" style={{ margin: "4px 0 0" }}>SHA-256 {rep.sha256} (verified on import; it shows the file wasn&apos;t changed after it was produced, not who produced it)</p>
      </div>
      {rep.remarks?.statement && <section className="card" aria-labelledby="h-stmt"><h2 id="h-stmt">Statement from {rep.organization}</h2><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{rep.remarks.statement}</p></section>}
      {rep.metrics.map((g) => (
        <section key={g.title} className="card tight">
          <div className="tx"><table className="small">
            <thead><tr><th scope="col">{g.title}</th><th scope="col" className="num">This report</th><th scope="col" className="num">Change</th>{hasTargets && <th scope="col">Target</th>}</tr></thead>
            <tbody>{g.metrics.map((m) => { const c = change(m, prev ? figure(prev.report, m.key) : null); return (
              <tr key={m.key}><th scope="row" style={{ fontWeight: 400 }}>{m.label}{remarkOn(rep, m.key) && <div className="mut" style={{ whiteSpace: "pre-wrap" }}><b>Remark:</b> {remarkOn(rep, m.key)}</div>}</th><td className="num">{share(m)}</td>
                <td className="num" style={{ color: c?.tone === "ok" ? "var(--ok)" : c?.tone === "bad" ? "var(--bad)" : undefined }}>{c?.text ?? "—"}</td>
                {hasTargets && (() => { const k = checkTarget(m, targets); return <td>{k ? <Chip v={`${k.met ? "Met" : "Missed"}: ${k.text}`} tone={k.met ? "ok" : "bad"} /> : ""}</td>; })()}</tr>); })}</tbody>
          </table></div>
        </section>))}
      {rep.systems && (
        <section className="card tight" aria-labelledby="h-sys">
          <h2 id="h-sys" style={{ padding: "10px 12px 0" }}>Systems</h2>
          <div className="tw"><table className="small">
            <thead><tr><th scope="col">System</th><th scope="col">Impact</th><th scope="col">Authorization</th><th scope="col" className="num">POA&amp;M open / late</th><th scope="col" className="num">Attention</th>{hasCtl && <th scope="col" className="num">Controls implemented / assessed</th>}{hasFw && <th scope="col">Frameworks</th>}<th scope="col">Accreditation</th></tr></thead>
            <tbody>{rep.systems.map((s, i) => (
              <tr key={i}><td>{s.name}{s.acronym && <span className="mut"> ({s.acronym})</span>}</td><td>{s.impact ?? "—"}{s.baseline && <div className="mut">{s.baseline}</div>}</td><td>{s.authorization}{s.ato_expires && <div className="mut">expires {s.ato_expires}</div>}</td>
                <td className="num">{s.poam_open} / {s.poam_late}</td><td className="num">{s.attention_red ? <Chip v={`${s.attention_red} red`} tone="bad" /> : ""} {s.attention_amber ? `${s.attention_amber} amber` : ""}</td>
                {hasCtl && <td className="num nowrap">{s.controls ? <>{s.controls.implemented_pct}% / {s.controls.assessed_pct}%<div className="mut">of {s.controls.total}{s.controls.overdue ? `, ${s.controls.overdue} overdue` : ""}</div></> : "—"}</td>}
                {hasFw && <td>{s.frameworks?.map((f) => `${f.framework}: ${f.state}${f.score != null && f.max ? ` (${f.score} of ${f.max})` : ""}`).join("; ") || "—"}</td>}
                <td>{s.accreditation.map((a) => `${a.program}: ${a.standing}`).join("; ") || "—"}</td></tr>))}</tbody>
          </table></div>
        </section>)}
      {rep.directives && (() => { const ds = rep.directives.map(safeDirective).filter((d): d is PostureDirective => !!d); return (
        <section className="card tight" aria-labelledby="h-dir">
          <h2 id="h-dir" style={{ padding: "10px 12px 0" }}>Security directives</h2>
          {!ds.length ? <p className="small mut" style={{ padding: "0 12px" }}>None of its systems has an open directive, or one closed in the past year.</p> : <div className="tw"><table className="small">
            <thead><tr><th scope="col">Directive</th><th scope="col">Compliance date</th><th scope="col">Standing</th><th scope="col" className="num">Systems</th><th scope="col" className="num">Done</th><th scope="col" className="num">Not met</th><th scope="col" className="num">Open / overdue</th><th scope="col">Reported to issuer</th></tr></thead>
            <tbody>{ds.map((d, i) => { const st = dirOrgState(d); return (
              <tr key={i}><td><b>{d.number}</b> {d.title}<div className="mut">{[d.kind, d.issuer].filter(Boolean).join(", ")}</div></td><td className="nowrap">{d.comply_due ?? "—"}</td><td><Chip v={st.state} tone={st.tone} /></td>
                <td className="num">{d.systems}</td><td className="num">{d.done}</td><td className="num">{d.not_met}</td><td className="num">{d.open} / {d.overdue}{d.not_acknowledged ? <div className="mut">{d.not_acknowledged} not acknowledged</div> : null}</td><td className="nowrap">{d.reported_on ?? "—"}</td></tr>); })}</tbody>
          </table></div>}
        </section>); })()}
      <section className="card tight" aria-labelledby="h-hist">
        <h2 id="h-hist" style={{ padding: "10px 12px 0" }}>Reports from this organization</h2>
        <p className="small mut" style={{ padding: "0 12px" }}>Newest first, with the key figures of each, so the trend shows; shares as a percentage of the systems or items counted.</p>
        <div className="tw"><table className="small"><thead><tr><th scope="col">As of</th><th scope="col">Received</th><th scope="col" className="num">Systems</th>{HIST.map(([, l]) => <th scope="col" key={l} className="num">{l}</th>)}<th scope="col" className="num">Red items</th></tr></thead>
          <tbody>{hist.map((h, i) => { const older = hist[i + 1]; return <tr key={h.id}><td className="nowrap">{h.id === r.id ? <b>{h.as_of.slice(0, 10)}</b> : <Link href={`/posture-reports/${h.id}`}>{h.as_of.slice(0, 10)}</Link>}</td><td className="nowrap">{h.received_at.slice(0, 10)}</td><td className="num">{h.report.systems_count}</td>
            {HIST.map(([k]) => { const m = figure(h.report, k), c = m && older ? change(m, figure(older.report, k)) : null; return <td key={k} className="num" style={{ color: c?.tone === "ok" ? "var(--ok)" : c?.tone === "bad" ? "var(--bad)" : undefined }} title={c && c.text !== "no change" ? `${c.text} since the report before` : undefined}>{short(m)}</td>; })}
            <td className="num">{h.report.attention.red}</td></tr>; })}</tbody>
        </table></div>
      </section>
      {!!u.is_admin && <form action={postureReportAction} className="noprint">
        <Back to="/posture-reports" /><Hidden name="op" value="delete" /><Hidden name="id" value={r.id} />
        <button className="sm">Remove this report</button> <span className="small mut">For a file imported by mistake; the removal is audited.</span>
      </form>}
    </div>
  );
}
