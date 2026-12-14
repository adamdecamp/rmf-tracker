import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { orgMetrics, snapshotsFor, snapshotData, pct, delta } from "@/lib/metrics";
import { unitTree } from "@/lib/orgs";
import { metricsAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";
import { UpstreamTargets } from "@/components/UpstreamTargets";
import { upstreamTargets, checkTarget, postureRemarks, signingStatus, fingerprintText } from "@/lib/posture-report";
import { PostureRemarksCard } from "@/components/PostureRemarksCard";
import { ReportingDuty } from "@/components/ReportingDuty";
import { SinceLastSent } from "@/components/SinceLastSent";
import { moduleOn } from "@/lib/modules";

export const metadata = { title: "Security metrics" };

export default async function Metrics({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const unit = Number(sp.unit) || null, fisma = sp.fisma === "1";
  const groups = orgMetrics(u, unit, fisma);
  const snaps = snapshotsFor(u, unit, fisma);
  const vs = snaps.find((x) => x.id === Number(sp.vs)) ?? snaps[0];
  const prev = vs ? snapshotData(vs) : undefined;
  const tree = unitTree();
  const qs = new URLSearchParams(Object.entries({ unit: unit ? String(unit) : "", fisma: fisma ? "1" : "", vs: sp.vs ?? "" }).filter(([, v]) => v)).toString();
  const back = `/metrics${qs ? `?${qs}` : ""}`;
  const today = new Date().toISOString().slice(0, 10);
  const up = upstreamTargets(), upT = up?.targets ?? {}, hasUp = Object.keys(upT).length > 0;
  const remarks = postureRemarks().figures, signing = signingStatus();
  return (
    <>
      <div className="head">
        <div><h1>Security metrics</h1><div className="sub">Organization roll-up of inventory, authorization, monitoring, privacy, vulnerability and incident measures, as of {today}{!u.is_admin && ", over the systems you can see"}</div></div>
        <a className="btn" href={`/api/metrics${qs ? `?${qs}` : ""}`}>Download CSV</a>
      </div>
      <Flash sp={sp} />
      <form method="get" action="/api/posture-report" className="card actions noprint" aria-label="Posture report">
        {unit && <Hidden name="unit" value={unit} />}{fisma && <Hidden name="fisma" value="1" />}
        <span className="small" style={{ flex: 3 }}><b>Posture report</b> for the organization this one answers to: these figures as a file their RAMP imports (Reported posture), with your remarks and a checksum.</span>
        <label className="chk small"><input type="checkbox" name="systems" value="1" /> Include a summary per system (names, authorization, POA&amp;M, attention, controls, frameworks, accreditation)</label>
        {moduleOn("directives") && <label className="chk small"><input type="checkbox" name="directives" value="1" /> Include where your systems stand on each security directive (TASKORDs, CISA directives)</label>}
        <label className="chk small"><input type="checkbox" name="include" value="1" /> Pass on the latest report received from each organization below (Reported posture)</label>
        <button className="sm" disabled={signing.state === "error"}>Download posture report</button>
        <span className="small" style={{ flexBasis: "100%" }}>{signing.state === "on" ? <>Signed with this installation&apos;s key ({signing.alg}), fingerprint <span className="mono">{fingerprintText(signing.fingerprint)}</span>. <a href="/api/posture-signing-key">Public key</a> for the organization above to trust; confirm the fingerprint with them by phone or in person.</>
          : signing.state === "error" ? <span style={{ color: "var(--bad)" }}>{signing.error} Fix it, or unset RMF_POSTURE_SIGNING_KEY, to produce reports.</span>
          : <span className="mut">Not signed. To sign reports, set RMF_POSTURE_SIGNING_KEY on the server to a private key file (ECDSA P-384 recommended).</span>}</span>
      </form>
      <ReportingDuty back={back} admin={!!u.is_admin} />
      <SinceLastSent unit={unit} fisma={fisma} groups={groups} admin={!!u.is_admin} />
      <UpstreamTargets back={back} admin={!!u.is_admin} groups={groups} />
      <PostureRemarksCard back={back} admin={!!u.is_admin} groups={groups} />
      <form method="get" className="card actions noprint">
        {tree.length > 0 && <label className="small">Unit <KeyedSelect name="unit" defaultValue={unit ?? ""}><option value="">Whole organization</option>{tree.map((t) => <option key={t.id} value={t.id}>{"  ".repeat(t.depth)}{t.name}</option>)}</KeyedSelect></label>}
        <label className="chk" style={{ margin: 0 }}><input type="checkbox" name="fisma" value="1" defaultChecked={fisma} /> FISMA-reportable systems only</label>
        {snaps.length > 0 && <label className="small">Compare with <KeyedSelect name="vs" defaultValue={vs?.id ?? ""}>{snaps.map((x) => <option key={x.id} value={x.id}>{x.taken_at.slice(0, 10)}{x.label ? ` · ${x.label}` : ""}</option>)}</KeyedSelect></label>}
        <button className="sm">Show</button>
      </form>
      <div className="grid g2">
        {groups.map((g) => (
          <section key={g.title} className="card tight" aria-labelledby={`m-${g.title}`}>
            <h2 id={`m-${g.title}`} style={{ padding: "10px 12px 0" }}>{g.title}</h2>
            <table className="small">
              <thead><tr><th scope="col">Measure</th><th scope="col" className="num">Count</th><th scope="col" className="num">Percent</th>{prev && <th scope="col" className="num">Change</th>}{hasUp && g.metrics.some((m) => checkTarget(m, upT)) && <th scope="col">Target</th>}</tr></thead>
              <tbody>{g.metrics.map((m) => {
                const p = pct(m), d = prev ? delta(m, prev[m.key]) : null;
                return (
                  <tr key={m.key}>
                    <td>{m.label}{remarks[m.key] && <div className="mut" style={{ whiteSpace: "pre-wrap" }}><b>Remark:</b> {remarks[m.key]}</div>}</td>
                    <td className="num nowrap">{m.value}{m.of !== undefined && <span className="mut"> of {m.of}</span>}</td>
                    <td className="num">{p != null ? `${p}%` : m.of === 0 ? <span className="mut">n/a</span> : ""}</td>
                    {prev && <td className="num nowrap" style={{ color: d?.good === true ? "var(--ok)" : d?.good === false ? "var(--bad)" : undefined }}>{d ? `${d.d > 0 ? "+" : ""}${d.d}${d.unit ? ` ${d.unit}` : ""}` : <span className="mut">—</span>}</td>}
                    {hasUp && g.metrics.some((x) => checkTarget(x, upT)) && <td>{(() => { const k = checkTarget(m, upT); return k ? <><Chip v={k.met ? "Met" : "Missed"} tone={k.met ? "ok" : "bad"} /><div className="mut nowrap">{k.text}</div></> : null; })()}</td>}
                  </tr>
                );
              })}</tbody>
            </table>
          </section>
        ))}
      </div>
      {u.is_admin ? <div className="card">
        <h2>Snapshots</h2>
        <p className="small mut" style={{ marginTop: 0 }}>Save the figures at the end of each reporting period (for example each quarter) to see how they change. Snapshots are kept for this unit and system selection.{prev && <> Changes above are against {vs!.taken_at.slice(0, 10)}{vs!.label ? ` (${vs!.label})` : ""}; for percentages they are in percentage points.</>}</p>
        {snaps.length > 0 && (
          <table className="small">
            <thead><tr><th scope="col">Taken</th><th scope="col">Label</th><th scope="col">By</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{snaps.map((x) => (
              <tr key={x.id}><td className="nowrap">{fmtDate(x.taken_at)}</td><td>{x.label || "—"}</td><td>{x.taken_by ?? "—"}</td>
                <td className="nowrap"><Link className="btn sm" href={`/metrics?${new URLSearchParams({ ...(unit ? { unit: String(unit) } : {}), ...(fisma ? { fisma: "1" } : {}), vs: String(x.id) })}`} aria-label={`Compare with the snapshot of ${x.taken_at.slice(0, 10)}`}>Compare</Link>
                  {!!u.is_admin && <form action={metricsAction} style={{ display: "inline" }}><Back to={back} /><Hidden name="op" value="delete" /><Hidden name="snapshot_id" value={x.id} /> <button className="sm danger" aria-label={`Delete the snapshot of ${x.taken_at.slice(0, 10)}`}>Delete</button></form>}</td></tr>
            ))}</tbody>
          </table>
        )}
        {!!u.is_admin && (
          <form action={metricsAction} className="actions" style={{ marginTop: 10 }}>
            <Back to={back} /><Hidden name="op" value="save" />{unit && <Hidden name="unit" value={unit} />}{fisma && <Hidden name="fisma" value="1" />}
            <label className="small">Label <input name="label" maxLength={100} placeholder={`e.g. FY${String(new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0)).slice(2)} Q1`} /></label>
            <button className="pri sm">Save snapshot</button>
          </form>
        )}
      </div> : <p className="small mut">Snapshots cover every system, so comparing with them is for administrators: these figures cover only the systems you can see.</p>}
    </>
  );
}
