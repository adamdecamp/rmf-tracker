import Link from "next/link";
import { assessProgressPicture } from "@/lib/assess-progress";
import { progressLines } from "@/lib/assess-progress-core";
import { ctlEvidencePicture } from "@/lib/ctl-evidence";
import { evidenceLines } from "@/lib/ctl-evidence-core";
import { ownerPicture } from "@/lib/ownership";
import { ownerLines } from "@/lib/ownership-core";
import { msPicture } from "@/lib/poam-ms";
import { msLines } from "@/lib/poam-ms-core";
import { findingPicture } from "@/lib/findings";
import { findingLines } from "@/lib/findings-core";
import { inheritPicture, consumersOf } from "@/lib/inherit";
import { inheritLines, inheritText } from "@/lib/inherit-core";
import { implPlanPicture } from "@/lib/impl-plan";
import { poamAcceptPicture } from "@/lib/poam-accept";
import { loadSystem } from "@/lib/page";
import { systemStats, stepProgress, lastWorkflow, systemControls, baselineName } from "@/lib/systems";
import { STEPS, WORKFLOWS, daysUntil } from "@/lib/rmf";
import { all, get } from "@/lib/db";
import { ztReadiness } from "@/lib/zt";
import { auditEvidence } from "@/lib/audit-status";
import { stigSummary } from "@/lib/stig";
import { scanSummary, SCAN_MAX_AGE_DAYS } from "@/lib/scan";
import { ppsmPicture, ppsEntries } from "@/lib/ppsm";
import { inventoryPicture } from "@/lib/inventory";
import { privacyPicture } from "@/lib/privacy";
import { interconnectPicture, interconnections, unregisteredPorts } from "@/lib/interconnect";
import { reviewSummary } from "@/lib/reviews";
import { setStep } from "@/app/actions";
import { Back, Bar, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";
import { registrationPicture } from "@/lib/registration";
import { schedulePicture } from "@/lib/schedule";
import { artifactPicture } from "@/lib/artifacts";
import { systemStandings } from "@/lib/frameworks";
import { fedrampOpsInput } from "@/lib/fedramp-ver";
import { fedrampReminders } from "@/lib/fedramp-ops-core";
import { conditionsFor } from "@/lib/ato-conditions";
import { conditionSummary } from "@/lib/ato-conditions-core";
import { revName } from "@/lib/rev";


import { cryptoItems, cryptoPosture } from "@/lib/crypto";
import { appointmentPicture } from "@/lib/appointments";
import { systemDirectives } from "@/lib/directives";
import { iaPicture } from "@/lib/niap";
import { maintenancePicture } from "@/lib/maintenance";
import { inheritanceProblems } from "@/lib/crm";
import { systemPersonnel, eligibilityNeeded, disabledRoleHolders } from "@/lib/personnel";
import { facilityPicture } from "@/lib/facility";
import { certPicture, EXPIRY_URGENT_DAYS } from "@/lib/certs";
import { enabledModules, pathOff, workflowOn } from "@/lib/modules";
export default async function Overview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const st = systemStats(sys.id);
  const prog = stepProgress(sys.id);
  const zt = st.total ? ztReadiness(systemControls(sys.id)) : null;
  const rap = auditEvidence(sys.id);
  const stig = stigSummary(sys.id);
  const scan = scanSummary(sys.id);
  const pps = ppsmPicture(sys.id).summary;
  const inv = inventoryPicture(sys.id).summary;
  const priv = privacyPicture(sys.id);
  const icp = interconnectPicture(sys.id), ic = icp.summary;
  // Active cross-domain connections whose solution is unnamed, unrecorded or not on the NCDSMO Baseline List.
  const cdsGaps = icp.list.filter((c) => c.status === "Active" && icp.check.get(c.id)!.issues.some((x) => /NCDSMO|cross-domain solution and its version/.test(x))).length;
  const rv = reviewSummary(sys.id);
  const active = rap.evals.filter((e) => !e.user.disabled);
  const d = daysUntil(sys.ato_expiration);
  const recent = all<{ at: string; username: string; action: string }>("SELECT at, username, action FROM audit_log WHERE system_id = ? ORDER BY id DESC LIMIT 8", sys.id);
  const base = `/systems/${sys.id}`;
  // Links into turned-off modules (their tabs or pages) are left out of next actions.
  const mods = enabledModules();
  const linkOn = (h: string) => { const path = h.split(/[?#]/)[0]; return path.startsWith(`${base}/`) ? !pathOff(path.slice(base.length), mods, "tabs") : !pathOff(path, mods, "nav"); };
  const fws = systemStandings(sys.id);
  const next: [string, string][] = [];
  for (const p of inheritanceProblems(sys.id)) next.push([`${base}/select`, `Inheritance: ${p}`]);
  for (const l of findingLines(findingPicture(sys.id), 3)) next.push([`${base}/controls?finding=${l.includes("Satisfied before") ? "regressed" : "untracked"}`, `Findings: ${l}.`]);
  for (const l of inheritLines(inheritPicture(sys.id).problems, 3)) next.push([`${base}/controls?inherit=problem`, `Inheritance: ${l}.`]);
  const provided = sys.is_ccp ? consumersOf(sys.id) : null;
  if (!sys.registered_at) next.push([`${base}/prepare`, "Complete system details and register the system (P-18)."]);
  { const ia = iaPicture(sys.id); if (ia.required && ia.summary.attention) next.push([`${base}/inventory/niap`, `${ia.summary.attention} IA or IA-enabled product(s) don't meet SA-4(7): NIAP evaluation, or validated cryptography where no protection profile exists.`]); }
  for (const x of systemDirectives(sys.id)) {
    const at = `/directives/${x.d.id}?respond=${sys.id}#respond`;
    if (x.k.state === "Overdue") next.push([at, `${x.d.number}: compliance was due ${x.k.due}. Carry it out, or report the degree of noncompliance (SI-5).`]);
    else if (x.k.state === "Not acknowledged") next.push([at, `${x.d.number}: acknowledge receipt (due ${x.k.due}).`]);
    else if (x.k.state === "Due soon") next.push([at, `${x.d.number}: compliance due ${x.k.due}.`]);
  }
  { const ap = artifactPicture(sys.id); if (ap.overdue) next.push([`${base}/artifacts?state=overdue`, `${ap.overdue} artifact(s) are past their review date.`]); }
  for (const f of schedulePicture(sys.id).flags) next.push([`${base}/schedule`, `Schedule: ${f.text}`]);
  for (const c of registrationPicture(sys.id).checks) next.push([`${base}/prepare#registration`, `Registration: ${c.text}`]);
  if (!sys.conf) next.push([`${base}/categorize`, "Add information types to categorize the system (C-2)."]);
  else if (sys.categorization_status !== "approved") next.push([`${base}/categorize`, "Submit the categorization for ISSM/AO approval (C-3)."]);
  if (!st.total) next.push([`${base}/select`, "Select a control baseline and overlays (S-1, S-2)."]);
  else if (st.implPct < 100) next.push([`${base}/controls`, `Document implementation for ${st.total - Math.round((st.implPct * st.total) / 100)} remaining controls (S-4, I-1).`]);
  if (st.total && st.notAssessed) next.push([`${base}/assess`, `${st.notAssessed} controls have not been assessed (A-3).`]);
  { const pa = poamAcceptPicture(sys.id);
    if (pa.expired.length) next.push([`${base}/poam?show=all`, `${pa.expired.length} POA&M risk acceptance(s) have expired: ${pa.expired.slice(0, 3).join(", ")}${pa.expired.length > 3 ? " and more" : ""}. The AO renews them or the items return to remediation.`]);
    if (pa.expiring.length) next.push([`${base}/poam?show=all`, `${pa.expiring.length} POA&M risk acceptance(s) expire within 30 days.`]);
    if (pa.noExpiry.length) next.push([`${base}/poam?show=all`, `${pa.noExpiry.length} POA&M risk acceptance(s) have no expiry date; the AO sets one.`]);
    if (pa.beyond.length) next.push([`${base}/poam`, `${pa.beyond.length} open POA&M item(s) are scheduled beyond the remediation timeline; record why or have the AO accept the risk.`]); }
  { const ap = assessProgressPicture(sys.id); progressLines(ap).forEach((l, i) => next.push([`${base}/assess/${ap[i].id}`, `Assessment: ${l}.`])); }
  for (const l of evidenceLines(ctlEvidencePicture(sys.id), 3)) next.push([`${base}/controls?evidence=gap`, `Evidence: ${l}.`]);
  for (const l of ownerLines(ownerPicture(sys.id))) next.push([l.includes("control") ? `${base}/controls?owner=gap` : `${base}/poam?own=gap`, `Owners: ${l}.`]);
  for (const l of msLines(msPicture(sys.id))) next.push([`/poam?system=${sys.id}&ms=1`, `${l}.`]);
  { const ip = implPlanPicture(sys.id);
    if (ip.late.length) next.push([`${base}/controls?plan=late`, `${ip.late.length} control(s) are past their planned implementation date: ${ip.late.slice(0, 4).join(", ")}${ip.late.length > 4 ? " and more" : ""}. Implement them or set a new date (PL-2, CA-5).`]);
    if (ip.noDate.length) next.push([`${base}/controls?plan=nodate`, `${ip.noDate.length} control(s) not yet implemented have no planned implementation date.`]); }
  if (stig.cat1) next.push([`${base}/stigs`, `${stig.cat1} open CAT I STIG finding(s).`]);
  if (scan.overdueCat1) next.push([`${base}/scans?overdue=1&cat=high`, `${scan.overdueCat1} CAT I vulnerabilit${scan.overdueCat1 === 1 ? "y is" : "ies are"} past the 30-day remediation date.`]);
  for (const c of priv.conflicts) next.push([`${base}/privacy`, `Privacy: ${c}`]);
  if (!priv.summary.started || priv.det.required === null) next.push([`${base}/privacy`, "Complete the privacy threshold analysis (PTA)."]);
  else if (priv.summary.review === "Overdue") next.push([`${base}/privacy`, `PIA review was due ${priv.summary.nextReview}.`]);
  else if (priv.summary.status !== "Approved") next.push([`${base}/privacy`, `PTA/PIA is ${priv.summary.status}; it needs privacy officer approval (RA-8).`]);
  if (rv.overdue) next.push([`${base}/reviews`, `${rv.overdue} recurring test(s) or review(s) are overdue: ${rv.overdueNames.slice(0, 4).join(", ")}${rv.overdue > 4 ? ` and ${rv.overdue - 4} more` : ""}.`]);
  else if (!rv.total) next.push([`${base}/reviews`, "Track the annual tests and reviews: contingency and incident response tests, plan reviews, the annual assessment."]);
  if (cdsGaps) next.push([`${base}/interconnections`, `${cdsGaps} cross-domain connection(s) need their solution named or on the NCDSMO Baseline List (DoDI 8540.01).`]);
  if (ic.noAgreement + ic.expired) next.push([`${base}/interconnections`, `${ic.noAgreement + ic.expired} interconnection(s) lack a signed, current agreement (CA-3).`]);
  if (ic.expiring + ic.review) next.push([`${base}/interconnections`, `${ic.expiring + ic.review} interconnection agreement(s) need renewal or the annual review.`]);
  { const cp = cryptoPosture(cryptoItems(sys.id), new Date().toISOString().slice(0, 10));
    if (cp.cui) next.push([`${base}/crypto`, `${cp.cui} cryptographic use(s) protect CUI without FIPS-validated cryptography (SC-13, 3.13.11).`]);
    if (cp.revoked) next.push([`${base}/crypto`, `${cp.revoked} cryptographic module(s) have a revoked CMVP certificate.`]);
    if (cp.pqOverdue) next.push([`${base}/crypto`, `${cp.pqOverdue} post-quantum migration(s) are past their planned date.`]); }
  { const app = appointmentPicture(sys.id), apc = app.check;
    for (const c of app.conflicts) next.push([`${base}/prepare#roles`, `Roles: ${c}`]);
    if (apc.ended.length) next.push([`${base}/prepare#roles`, `Appointment ended: ${apc.ended.slice(0, 3).join(", ")}${apc.ended.length > 3 ? ` and ${apc.ended.length - 3} more` : ""} (P-1).`]); }
  { const mt = maintenancePicture(sys.id).summary; if (mt.attention) next.push([`${base}/inventory/maintenance`, `${mt.attention} maintenance record${mt.attention === 1 ? " needs" : "s need"} attention${mt.noMfa ? `, including ${mt.noMfa} nonlocal session${mt.noMfa === 1 ? "" : "s"} without multifactor authentication` : ""} (MA-2, MA-4, MA-5).`]); }
  if (inv.unsupported) next.push([`${base}/inventory?eol=Unsupported`, `${inv.unsupported} component(s) are past vendor end of support (SA-22).`]);
  if (inv.unmanaged) next.push([`${base}/inventory`, `${inv.unmanaged} scanned host(s) are not in the inventory (CM-8).`]);
  if (pps.undeclared) next.push([`${base}/ppsm`, `${pps.undeclared} port(s) seen listening in scans are not in the PPSM registry (CM-7).`]);
  if (pps.mismatched) next.push([`${base}/ppsm`, `${pps.mismatched} PPSM registry entr${pps.mismatched === 1 ? "y disagrees" : "ies disagree"} with the registration profile's networks or classification.`]);
  { const reg = ppsEntries(sys.id, false);
    const gaps = reg.length ? interconnections(sys.id).filter((c) => c.status !== "Disconnected").reduce((n, c) => n + unregisteredPorts(c.ports, reg).length, 0) : 0;
    if (gaps) next.push([`${base}/ppsm`, `${gaps} port${gaps === 1 ? "" : "s"} named on interconnections ${gaps === 1 ? "is" : "are"} not in the PPSM registry (DoDI 8551.01).`]); }
  { const cs = certPicture(sys.id).rows.filter(({ k }) => k.daysLeft !== null && k.daysLeft <= EXPIRY_URGENT_DAYS);
    if (cs.length) next.push([`${base}/crypto/certificates`, `${cs.length} PKI certificate${cs.length === 1 ? "" : "s"} expired or expiring within ${EXPIRY_URGENT_DAYS} days: ${cs.slice(0, 3).map(({ c }) => `${c.name}${c.owner_name ? ` (owner ${c.owner_name})` : ""}`).join(", ")}${cs.length > 3 ? ` and ${cs.length - 3} more` : ""} (SC-17).`]); }
  { const fp = facilityPicture(sys.id);
    for (const p of fp.problems) next.push([`${base}/inventory/facilities`, `Facility: ${p}`]);
    const due = fp.rows.filter(({ f, k }) => f.status === "In use" && !k.problems.length && k.warnings.some((w) => /^Approval review due/.test(w)));
    if (due.length) next.push([`${base}/inventory/facilities`, `Facility approval review due within 90 days: ${due.map(({ f }) => `${f.name} (${f.review_due})`).join(", ")}.`]); }
  { const d = disabledRoleHolders(sys.id);
    if (d.length) next.push([`${base}/prepare#roles`, `Held by a disabled account: ${d.slice(0, 3).map((x) => `${x.role} (${x.display_name}${x.unit ? `, through ${x.unit}` : ""})`).join(", ")}${d.length > 3 ? ` and ${d.length - 3} more` : ""}. Remove or reassign the role${d.some((x) => x.unit) ? "; roles that come through a unit are changed on the Organization page" : ""} (PS-4, AC-2).`]); }
  if (can(["AO", "SO", "ISSM", "ISSO"])) { const p = systemPersonnel(sys.id);
    if (eligibilityNeeded(p.classification) && p.bad) next.push([`${base}/prepare#personnel`, `${p.bad} role holder${p.bad === 1 ? " is" : "s are"} not cleared for this ${p.classification} system: eligibility or SF 312 missing (PS-3, PS-6).`]); }
  if (pps.red) next.push([`${base}/ppsm`, `${pps.red} registered service(s) are banned by the PPSM CAL.`]);
  if (scan.stale) next.push([`${base}/scans`, `${scan.stale} host(s) not scanned in ${SCAN_MAX_AGE_DAYS} days (RA-5).`]);
  { const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items p WHERE p.system_id = ? AND p.status IN ('Open','Ongoing') AND p.control_id IS NOT NULL AND p.control_id <> '' AND NOT EXISTS (SELECT 1 FROM system_controls sc WHERE sc.system_id = p.system_id AND sc.control_id = p.control_id AND sc.included = 1)", sys.id)?.n ?? 0;
    if (n) next.push([`${base}/poam`, `${n} open POA&M item${n === 1 ? " is" : "s are"} for ${n === 1 ? "a control" : "controls"} no longer selected for the system: close ${n === 1 ? "it" : "them"} or tie ${n === 1 ? "it" : "them"} to a selected control.`]); }
  {
    // FedRAMP 2026 deadlines; several vulnerability items collapse to one line here (each is in the reminder digest).
    const fo = fedrampOpsInput(sys.id, sys.name);
    if (fo) {
      const rs = fedrampReminders(fo, new Date().toISOString().slice(0, 10));
      const vr = rs.filter((r) => r.path.includes("/fedramp/vulns/")), other = rs.filter((r) => !r.path.includes("/fedramp/vulns/"));
      if (vr.length > 3) next.push([`${base}/fedramp/vulns`, `FedRAMP: ${vr.filter((r) => r.urgency === "Overdue").length} vulnerability record(s) overdue and ${vr.filter((r) => r.urgency === "Due soon").length} due soon.`]);
      else for (const r of vr) next.push([r.path, `FedRAMP: ${r.title}`]);
      for (const r of other) next.push([r.path, `FedRAMP: ${r.title}`]);
    }
  }
  if (st.poamLate) next.push([`${base}/poam`, `${st.poamLate} POA&M items are past their scheduled completion.`]);
  { const cs = conditionSummary(conditionsFor(sys.id), new Date().toISOString().slice(0, 10)); if (cs.overdue) next.push([`${base}/authorize#conditions`, `${cs.overdue} condition(s) of the authorization past due.`]); else if (cs.soon) next.push([`${base}/authorize#conditions`, `${cs.soon} condition(s) of the authorization due within 14 days.`]); }
  if (d != null && d <= 90) next.push([`${base}/authorize`, d < 0 ? "Authorization has expired." : `Authorization expires in ${d} days.`]);
  for (const r of fws) if (r.standing.tone !== "ok") next.push([`${base}/frameworks`, `${r.t.label} (required): ${r.standing.state}. ${r.standing.detail}`]);
  if (rap.oldest && Date.now() - Date.parse(rap.oldest) > 30 * 86400000) next.push([`${base}/audit-status`, "A.U.D.I.T. personnel snapshot is more than 30 days old."]);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Controls selected" v={st.total} h={`${st.implPct}% implemented`} />
        <Kpi l="Assessed satisfied" v={`${st.assessPct}%`} h={`${st.ots} other than satisfied · ${st.overdueAssessments} overdue`} />
        <Kpi l="Open POA&M" v={st.poamOpen} h={`${st.poamHigh} high/very high · ${st.poamLate} late`} />
        <Kpi l="Authorization" v={<Chip v={d != null && d < 0 ? "Expired" : sys.ato_status} />} h={sys.ato_expiration ? `Expires ${fmtDate(sys.ato_expiration)}` : "No termination date"} />
      </div>
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>Next actions</h2>
            {next.some(([h]) => linkOn(h)) ? <ul style={{ margin: 0, paddingLeft: 18 }}>{next.filter(([h]) => linkOn(h)).map(([h, t]) => <li key={t}><Link href={h}>{t}</Link></li>)}</ul> : <p className="mut">Nothing outstanding.</p>}
          </div>
          <div className="card">
            <h2>RMF progress</h2>
            <table><thead className="sr-only"><tr><th scope="col">RMF step</th><th scope="col">Purpose</th><th scope="col">Tasks complete</th></tr></thead><tbody>{STEPS.map((s) => {
              const p = prog[s.id] ?? { done: 0, total: 0 };
              return <tr key={s.id}><td style={{ width: 130 }}><Link href={`${base}/${s.id}`}><b>{s.name}</b></Link></td><td className="small mut">{s.purpose}</td><td style={{ width: 140 }}>{p.done}/{p.total}<Bar parts={[{ v: p.done, cls: "ok" }, { v: p.total - p.done }]} /></td></tr>;
            })}</tbody></table>
            {can(["SO", "ISSM", "AO"]) && (
              <form action={setStep} className="row" style={{ marginTop: 12 }}>
                <Back to={base} /><Hidden name="system_id" value={sys.id} />
                <label className="f">Current RMF step<KeyedSelect name="step" defaultValue={sys.current_step}>{STEPS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
                <button className="auto">Update</button>
              </form>
            )}
          </div>
        </div>
        <div>
          <div className="card">
            <h2>Frameworks</h2>
            <p className="small" style={{ marginTop: 0 }}><b>RMF:</b> {revName(sys.control_rev)}, {baselineName(sys.baseline)}</p>
            {fws.length ? fws.map((r) => <p key={r.target} className="small" style={{ margin: "4px 0" }}><b>{r.t.label}:</b> <Chip v={r.standing.state} tone={r.standing.tone} /></p>)
              : <p className="small mut" style={{ margin: "4px 0" }}>No other framework required.</p>}
            <Link className="small" href={`${base}/frameworks`}>{fws.length ? "Details" : "Record required frameworks"}</Link>
          </div>
          {provided && (
            <div className="card">
              <h2>Common controls provided</h2>
              <p className="small" style={{ marginTop: 0 }}>{provided.inheritances ? <>{provided.systems} system(s) inherit {provided.controls.length} of this system&apos;s controls ({provided.inheritances} inheritances in all).</> : "No system inherits from this one yet."}</p>
              {provided.problems.length > 0 && <>
                <p className="small" style={{ color: "var(--warn)" }}>{provided.problems.length} control(s) inherited by other systems have a problem here:</p>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{provided.problems.slice(0, 8).map((c) => <li key={c.control_id}><Link href={`${base}/controls/${c.control_id}`}>{c.label}</Link> {inheritText[c.state!]}, inherited by {c.systems} system(s)</li>)}</ul>
                {provided.problems.length > 8 && <p className="small mut">and {provided.problems.length - 8} more</p>}
              </>}
            </div>
          )}
          <div className="card">
            <h2>Reviews</h2>
            <table><thead className="sr-only"><tr><th scope="col">Review</th><th scope="col">Status</th></tr></thead><tbody>{Object.entries(WORKFLOWS).filter(([k]) => workflowOn(k)).map(([k, w]) => {
              const l = lastWorkflow(sys.id, k);
              return <tr key={k}><td>{w.name}</td><td>{l ? <Chip v={l.status} /> : <span className="mut small">Not submitted</span>}</td></tr>;
            })}</tbody></table>
          </div>
          <div className="card">
            <h2>Integrations</h2>
            {mods.has("zerotrust") && <p className="small"><b>Zero Trust:</b> {zt ? <>Target {zt.levels["Target"]?.ready ?? 0}% · Advanced {zt.levels["Advanced"]?.ready ?? 0}% <Link href={`${base}/zero-trust`}>details</Link></> : "Select controls first."}</p>}
            {mods.has("stigs") && <p className="small"><b>STIGs:</b> {stig.checklists ? <>{stig.cat1} CAT I · {stig.cat2} CAT II · {stig.cat3} CAT III open on {stig.hosts} host(s){stig.compliance != null && <>, {stig.compliance}% compliant</>} <Link href={`${base}/stigs`}>details</Link></> : <>No checklists. <Link href={`${base}/stigs`}>Import</Link></>}</p>}
            {mods.has("scans") && <p className="small"><b>ACAS scans:</b> {scan.hosts ? <>{scan.cat1} CAT I · {scan.cat2} CAT II · {scan.cat3} CAT III on {scan.hosts} host(s), {scan.overdue} past due{scan.credentialed < scan.hosts && <>, {scan.hosts - scan.credentialed} uncredentialed</>} <Link href={`${base}/scans`}>details</Link></> : <>No scans. <Link href={`${base}/scans`}>Import</Link></>}</p>}
            {mods.has("privacy") && <p className="small"><b>Privacy:</b> {priv.summary.started ? <>{priv.det.headline} · {priv.summary.status}{priv.summary.nextReview ? `, review ${priv.summary.nextReview}` : ""}{priv.summary.open ? `, ${priv.summary.open} open obligation(s)` : ""} <Link href={`${base}/privacy`}>details</Link></> : <>No PTA yet. <Link href={`${base}/privacy`}>Start the PTA</Link></>}</p>}
            <p className="small"><b>Recurring reviews:</b> {rv.total ? <>{rv.total} tracked, {rv.overdue} overdue, {rv.soon} due within 30 days <Link href={`${base}/reviews`}>details</Link></> : <>None tracked. <Link href={`${base}/reviews`}>Set up</Link></>}</p>
            <p className="small"><b>Interconnections:</b> {ic.total ? <>{ic.active} active, {ic.planned} planned; {ic.current} with a current agreement{ic.noAgreement + ic.expired ? `, ${ic.noAgreement + ic.expired} without` : ""} <Link href={`${base}/interconnections`}>details</Link></> : <>None recorded. <Link href={`${base}/interconnections`}>Add</Link></>}</p>
            {mods.has("inventory") && <p className="small"><b>Inventory:</b> {inv.hw + inv.sw ? <>{inv.hw} hardware · {inv.sw} software, {inv.unsupported} past end of support{inv.soon ? `, ${inv.soon} ending within a year` : ""} <Link href={`${base}/inventory`}>details</Link></> : <>Empty. <Link href={`${base}/inventory`}>Add components</Link></>}</p>}
            {mods.has("ppsm") && <p className="small"><b>PPSM:</b> {pps.active ? <>{pps.active} registered{pps.pending ? `, ${pps.pending} pending review` : ""}{pps.scanned ? `, ${pps.undeclared} unregistered listening port(s)` : ""} <Link href={`${base}/ppsm`}>details</Link></> : <>No ports, protocols or services registered. <Link href={`${base}/ppsm`}>Register</Link></>}</p>}
            {mods.has("audit") && <p className="small"><b>A.U.D.I.T.:</b> {rap.snaps.length ? <>{active.filter((e) => e.compliant).length}/{active.length} active users compliant across {rap.snaps.length} organization(s) <Link href={`${base}/audit-status`}>details</Link></> : <>No snapshots. <Link href={`${base}/audit-status`}>Import one</Link></>}</p>}
          </div>
          <div className="card">
            <h2>Recent activity</h2>
            {recent.map((r, i) => <div key={i} className="small"><span className="mut">{r.at.slice(0, 16)}</span> {r.username}: {r.action}</div>)}
            <Link className="small" href={`${base}/audit`}>Full history</Link>
          </div>
        </div>
      </div>
    </>
  );
}
