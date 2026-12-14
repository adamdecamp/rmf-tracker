import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { checklists, currentFindings, stigSummary, effSeverity, catOf, cciMap } from "@/lib/stig";
import { withRev, bareId } from "@/lib/rev";
import { all as dbAll } from "@/lib/db";
import { importStigs, deleteChecklist, stigPoams, stigToAssessment } from "@/app/actions";
import { Back, Bar, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "STIGs" };

const SEV_TONE: Record<string, string> = { high: "bad", medium: "warn", low: "info" };
const STATUS_LABEL: Record<string, string> = { Open: "Open", NotAFinding: "Not a Finding", Not_Applicable: "Not Applicable", Not_Reviewed: "Not Reviewed" };

export default async function Stigs({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  // Controls on the system: a CCI can map to one the baseline doesn't select, and its page would not exist.
  const onSystem = new Set(dbAll<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", sys.id).map((r) => r.control_id));
  const sp = await searchParams;
  const back = `/systems/${sys.id}/stigs`;
  const sum = stigSummary(sys.id);
  const cls = checklists(sys.id, sp.history === "1");
  const status = ["Open", "Not_Reviewed", "NotAFinding", "Not_Applicable"].includes(sp.status) ? sp.status : "Open";
  const sev = ["high", "medium", "low"].includes(sp.sev) ? sp.sev : "";
  const host = sp.host ?? "";
  const findings = currentFindings(sys.id, { status }).filter((f) => (!sev || effSeverity(f) === sev) && (!host || f.host_name === host));
  const cci = cciMap();
  const q = (o: Record<string, string>) => `${back}?${new URLSearchParams({ status, ...(sev ? { sev } : {}), ...(host ? { host } : {}), ...o })}`;
  const hosts = [...new Set(cls.map((c) => c.host_name))].sort();
  // Rules whose CCIs have no mapping for this system's 800-53 revision (common with older STIGs on Rev 5 systems).
  const all = currentFindings(sys.id);
  const unmapped = all.filter((f) => f.controls === "[]");
  const otherRev = unmapped.filter((f) => (JSON.parse(f.ccis) as string[]).some((c) => (cci.items[c]?.[sys.control_rev === "rev4" ? "r5" : "r4"] ?? []).length));
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Open CAT I" v={<span style={{ color: sum.cat1 ? "var(--bad)" : undefined }}>{sum.cat1}</span>} h={`CAT II ${sum.cat2} · CAT III ${sum.cat3}`} />
        <Kpi l="STIG compliance" v={sum.compliance == null ? "—" : `${sum.compliance}%`} h="Not a Finding ÷ reviewed applicable rules" />
        <Kpi l="Checklists" v={sum.checklists} h={`${sum.hosts} host(s) · ${sum.total} rule results`} />
        <Kpi l="Not reviewed" v={sum.notReviewed} h={sum.oldest ? `Oldest import ${fmtDate(sum.oldest)}` : "No imports"} />
      </div>
      {unmapped.length > 0 && (
        <div className="note">
          {unmapped.length} of {all.length} rule results cite CCIs that the DISA CCI list (version {cci.version}) does not map to {sys.control_rev === "rev4" ? "Rev. 4" : "Rev. 5"} controls, so they do not count toward any control.
          {otherRev.length > 0 && <> {otherRev.length} of them have only a {sys.control_rev === "rev4" ? "Rev. 5" : "Rev. 4"} mapping; DISA deliberately left those unmapped because the requirement moved or changed. Updated STIG releases cite current CCIs.</>}
        </div>
      )}
      <div className="grid g2">
        {(edit || can(["SCA"])) && (
          <form action={importStigs} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <h2>Import STIG checklists</h2>
            <p className="small mut">STIG Viewer 2 <span className="mono">.ckl</span>, STIG Viewer 3 <span className="mono">.cklb</span>, or a <span className="mono">.zip</span> of them (Evaluate-STIG and SCC output work too). A newer checklist for the same host and STIG replaces the previous one in the roll-up; history is kept.</p>
            <input type="file" name="file" aria-label="STIG checklists (.ckl, .cklb or .zip)" multiple required accept=".ckl,.cklb,.zip" style={{ marginBottom: 8 }} />
            <label className="chk"><input type="checkbox" name="link_components" defaultChecked /> Add each host to the system's component inventory (P-10, CM-8)</label>
            <button className="pri">Import</button>
            <p className="small mut" style={{ marginTop: 8 }}>Findings map to {sys.control_rev === "rev4" ? "Rev. 4" : "Rev. 5"} controls through the DISA CCI list (version {cci.version}).</p>
          </form>
        )}
        <div className="card">
          <h2>Use the results</h2>
          {(edit || can(["SCA"])) && (
            <form action={stigPoams} className="row" style={{ alignItems: "flex-end" }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <label className="f">Create POA&amp;M items for open findings at or above<KeyedSelect name="min" defaultValue="medium"><option value="high">CAT I</option><option value="medium">CAT II</option><option value="low">CAT III</option></KeyedSelect></label>
              <button className="auto" style={{ marginBottom: 10 }}>Create POA&amp;M items</button>
            </form>
          )}
          <p className="small mut">One item per STIG rule, listing every affected host. Re-running refreshes host lists instead of duplicating items. Due dates default to 30/90/180 days for CAT I/II/III.</p>
          {can(["SCA", "ISSM"]) && (
            <form action={stigToAssessment} style={{ marginTop: 10 }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <button>Record as a continuous monitoring assessment (M-2)</button>
              <p className="small mut" style={{ marginTop: 6 }}>Each mapped control becomes Other Than Satisfied if any of its STIG rules is open, Satisfied when all are reviewed and closed.</p>
            </form>
          )}
        </div>
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Checklists</h2>
          <Link className="btn sm" href={sp.history === "1" ? back : `${back}?history=1`}>{sp.history === "1" ? "Current only" : "Include superseded"}</Link>
        </div>
        <div className="tw" style={{ maxHeight: 420 }}><table>
          <thead><tr><th scope="col">Host</th><th scope="col">STIG</th><th scope="col">Release</th><th scope="col" className="num">CAT I</th><th scope="col" className="num">CAT II</th><th scope="col" className="num">CAT III</th><th scope="col" style={{ minWidth: 130 }}>Status</th><th scope="col">Imported</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{cls.map((c) => {
            const reviewed = c.total - c.not_reviewed;
            return (
              <tr key={c.id} className={c.superseded ? "dim" : undefined}>
                <td><Link href={q({ host: c.host_name, status: "Open" })}>{c.host_name}</Link><div className="small mut">{[c.target, c.host_ip, c.host_role].filter(Boolean).join(" · ")}</div></td>
                <td className="small">{c.stig_title}<div className="mut mono">{c.stig_id}</div></td>
                <td className="small">V{c.stig_version} {c.stig_release.replace(/Release:\s*/i, "R").replace(/Benchmark Date:\s*/i, "· ")}</td>
                <td className="num">{c.open_cat1 ? <Chip v={String(c.open_cat1)} tone="bad" /> : 0}</td><td className="num">{c.open_cat2}</td><td className="num">{c.open_cat3}</td>
                <td className="small">{reviewed}/{c.total} reviewed<Bar parts={[{ v: c.naf, cls: "ok" }, { v: c.open_cat1 + c.open_cat2 + c.open_cat3, cls: "bad" }, { v: c.na }, { v: c.not_reviewed, cls: "warn" }]} /></td>
                <td className="small nowrap">{fmtDate(c.imported_at)}{c.superseded ? <div className="mut">superseded</div> : null}</td>
                <td>{can(["ISSM", "ISSO", "SO"]) && <form action={deleteChecklist}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="checklist_id" value={c.id} /><button className="sm danger" aria-label={`Delete checklist ${c.stig_title} for ${c.host_name}`}>Delete</button></form>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!cls.length && <div className="empty">No checklists imported. Import a STIG Viewer checklist (.ckl or .cklb) to track its open findings here.</div>}
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Findings <span className="small mut" style={{ fontWeight: 400 }}>{findings.length}</span></h2>
          {Object.entries(STATUS_LABEL).map(([k, l]) => <Link key={k} className={`btn sm ${status === k ? "on" : ""}`} href={q({ status: k })}>{l}</Link>)}
          <form method="get" className="actions">
            <input type="hidden" name="status" value={status} />
            <KeyedSelect name="sev" aria-label="Filter by category" defaultValue={sev} style={{ width: 120 }}><option value="">All CATs</option><option value="high">CAT I</option><option value="medium">CAT II</option><option value="low">CAT III</option></KeyedSelect>
            <KeyedSelect name="host" aria-label="Filter by host" defaultValue={host} style={{ width: 180 }}><option value="">All hosts</option>{hosts.map((h) => <option key={h}>{h}</option>)}</KeyedSelect>
            <button className="sm">Filter</button>
          </form>
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">CAT</th><th scope="col">Rule</th><th scope="col">Host</th><th scope="col">Controls</th><th scope="col">Details</th></tr></thead>
          <tbody>{findings.slice(0, 1000).map((f) => {
            const s = effSeverity(f);
            const controls: string[] = JSON.parse(f.controls);
            return (
              <tr key={f.id}>
                <td className="nowrap"><Chip v={catOf(s)} tone={SEV_TONE[s]} />{f.severity_override && <div className="small mut" title={f.severity_justification}>overridden from {catOf(f.severity)}</div>}</td>
                <td><b className="mono small">{f.vuln_id}</b> <span className="mono small mut">{f.rule_ver}</span><div>{f.rule_title}</div><div className="small mut">{f.stig_title}</div></td>
                <td className="small">{f.host_name}</td>
                <td className="small">{controls.length ? controls.map((c) => onSystem.has(withRev(sys.control_rev, c)) ? <Link key={c} href={`/systems/${sys.id}/controls/${withRev(sys.control_rev, c)}`} className="mono" style={{ marginRight: 6 }}>{bareId(c).toUpperCase()}</Link> : <span key={c} className="mono mut" title="Not on this system" style={{ marginRight: 6 }}>{bareId(c).toUpperCase()}</span>) : <span className="mut">{(JSON.parse(f.ccis) as string[]).join(", ") || "no CCI"}</span>}</td>
                <td className="small" style={{ maxWidth: 380 }}>{f.finding_details && <div style={{ whiteSpace: "pre-wrap" }}>{f.finding_details.slice(0, 400)}</div>}{f.comments && <div className="mut">{f.comments.slice(0, 200)}</div>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {findings.length > 1000 && <p className="small mut" style={{ padding: "8px 16px" }}>Showing the first 1,000. Narrow by CAT or host.</p>}
        {!findings.length && <div className="empty">No findings in this view.</div>}
      </div>
    </>
  );
}
