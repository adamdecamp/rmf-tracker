import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { scanHosts, scanImports, vulnsByPlugin, scanSummary, SCAN_MAX_AGE_DAYS, SEVERITY_NAME } from "@/lib/scan";
import { remediationTimelines } from "@/lib/remediation";
import { catDays } from "@/lib/remediation-core";
import { catOf } from "@/lib/stig";
import { importScans, deleteScanImport, scanPoams, scanClosePoams, scanToAssessment } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Vulnerability scans" };

const CAT_TONE: Record<string, string> = { high: "bad", medium: "warn", low: "info" };
const SEV_TONE: Record<number, string> = { 4: "bad", 3: "bad", 2: "warn", 1: "info" };

export default async function Scans({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/scans`;
  const sum = scanSummary(sys.id);
  const hosts = scanHosts(sys.id, sp.history === "1");
  const imports = scanImports(sys.id);
  const cat = ["high", "medium", "low"].includes(sp.cat) ? sp.cat : "";
  const host = sp.host ?? "";
  const groups = vulnsByPlugin(sys.id, { cat: cat || undefined, host: host || undefined }).filter((g) => sp.overdue !== "1" || g.overdue);
  const now = Date.now();
  const age = (d: string | null) => (d ? Math.floor((now - Date.parse(d)) / 86_400_000) : null);
  const q = (o: Record<string, string>) => `${back}?${new URLSearchParams({ ...(cat ? { cat } : {}), ...(host ? { host } : {}), ...o })}`;
  const keys = [...new Set(hosts.filter((h) => !h.superseded).map((h) => h.host_key))].sort();
  const editor = edit || can(["SCA"]);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Open CAT I" v={<span style={{ color: sum.cat1 ? "var(--bad)" : undefined }}>{sum.cat1}</span>} h={`CAT II ${sum.cat2} · CAT III ${sum.cat3} (instances)`} />
        <Kpi l="Past remediation date" v={<span style={{ color: sum.overdue ? "var(--bad)" : undefined }}>{sum.overdue}</span>} h={`${sum.overdueCat1} CAT I${sum.iavmTracked ? ` · ${sum.iavmOverdue} of ${sum.iavmTracked} on IAVM dates` : ""} · of ${sum.plugins} distinct vulnerabilities`} />
        <Kpi l="Hosts" v={sum.hosts} h={`${sum.credentialed} credentialed · ${sum.stale} not scanned in ${SCAN_MAX_AGE_DAYS} days`} />
        <Kpi l="Known exploited (CISA KEV)" v={<span style={{ color: sum.kevOverdue ? "var(--bad)" : undefined }}>{sum.kev}</span>} h={`${sum.kevOverdue} past the KEV due date${sum.kevRansomware ? ` · ${sum.kevRansomware} used in ransomware` : ""} · ${sum.exploitable} with exploits available`} />
      </div>
      {sum.hosts > 0 && sum.credentialed < sum.hosts && (
        <div className="note">{sum.hosts - sum.credentialed} host(s) were scanned without credentials. Uncredentialed scans miss most missing patches and configuration flaws (RA-5(5)); DoD ACAS policy expects credentialed scans.</div>
      )}
      <div className="grid g2">
        {editor && (
          <form action={importScans} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <h2>Import ACAS / Nessus scans</h2>
            <p className="small mut">Export from ACAS (Tenable.sc) or Nessus in <span className="mono">.nessus</span> format, or upload a <span className="mono">.zip</span> of them. A Tenable.sc &quot;Vulnerability Detail List&quot; or Nessus CSV export also works; include informational results so credentialed scanning (plugin 19506) is recorded. Each host&apos;s newest scan is current; older scans stay as history. Policy compliance (audit file) results are counted but not imported here; use STIG checklists for those.</p>
            <input type="file" name="file" aria-label="Scan results (.nessus, .zip or .csv)" multiple required accept=".nessus,.zip,.csv" style={{ marginBottom: 8 }} />
            <label className="chk"><input type="checkbox" name="link_components" defaultChecked /> Add each host to the system&apos;s component inventory (CM-8)</label>
            <button className="pri">Import</button>
          </form>
        )}
        <div className="card">
          <h2>Use the results</h2>
          {editor && (
            <form action={scanPoams} className="row" style={{ alignItems: "flex-end" }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <label className="f">Create POA&amp;M items for vulnerabilities at or above<KeyedSelect name="min" defaultValue="medium"><option value="high">CAT I</option><option value="medium">CAT II</option><option value="low">CAT III</option></KeyedSelect></label>
              <button className="auto" style={{ marginBottom: 10 }}>Create POA&amp;M items</button>
            </form>
          )}
          <p className="small mut">One item per plugin, listing affected hosts, mapped to SI-2. Due {(() => { const d = catDays(remediationTimelines()); return `${d.high}/${d.medium}/${d.low}`; })()} days after first detection for CAT I/II/III (the organization's remediation timelines); adjust for IAVM dates. Critical and High plugins are CAT I unless DISA assigned a STIG severity.</p>
          {can(["ISSM", "ISSO", "SO"]) && (
            <form action={scanClosePoams} style={{ marginTop: 10 }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <button>Close POA&amp;M items fixed in rescans</button>
              <p className="small mut" style={{ marginTop: 6 }}>Marks scan POA&amp;M items Completed when the plugin is absent from the current scan of every listed host. Items with a host that has no current scan stay open.</p>
            </form>
          )}
          {can(["SCA", "ISSM"]) && (
            <form action={scanToAssessment} style={{ marginTop: 10 }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <button>Record as a continuous monitoring assessment (M-2)</button>
              <p className="small mut" style={{ marginTop: 6 }}>RA-5: all hosts scanned within {SCAN_MAX_AGE_DAYS} days, with credentials. RA-5(5): credentialed scanning. SI-2: nothing past its remediation date.</p>
            </form>
          )}
        </div>
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Vulnerabilities <span className="small mut" style={{ fontWeight: 400 }}>{groups.length}</span></h2>
          <Link className={`btn sm ${sp.overdue === "1" ? "on" : ""}`} href={q(sp.overdue === "1" ? {} : { overdue: "1" })}>Past due only</Link>
          <form method="get" className="actions">
            <KeyedSelect name="cat" aria-label="Filter by category" defaultValue={cat} style={{ width: 120 }}><option value="">All CATs</option><option value="high">CAT I</option><option value="medium">CAT II</option><option value="low">CAT III</option></KeyedSelect>
            <KeyedSelect name="host" aria-label="Filter by host" defaultValue={host} style={{ width: 200 }}><option value="">All hosts</option>{keys.map((h) => <option key={h}>{h}</option>)}</KeyedSelect>
            <button className="sm">Filter</button>
          </form>
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">CAT</th><th scope="col">Plugin</th><th scope="col" className="num">Hosts</th><th scope="col">First seen</th><th scope="col">Due</th><th scope="col">References</th><th scope="col">Solution</th></tr></thead>
          <tbody>{groups.slice(0, 1000).map((g) => (
            <tr key={g.plugin_id}>
              <td className="nowrap"><Chip v={catOf(g.cat)} tone={CAT_TONE[g.cat]} /><div className="small"><Chip v={SEVERITY_NAME[g.severity]} tone={SEV_TONE[g.severity]} /></div></td>
              <td><b className="mono small">{g.plugin_id}</b> {g.plugin_name}<div className="small mut">{g.family}{g.cvss3 != null ? ` · CVSS v3 ${g.cvss3}` : ""}{g.exploit ? " · exploit available" : ""}</div>{g.kev.length > 0 && <div className="small"><Chip v="CISA KEV" tone="bad" /> {g.kev.map((k) => `${k.cve} due ${k.due}${k.ransomware ? " (ransomware)" : ""}`).join(", ")}</div>}</td>
              <td className="num" title={g.hosts.join("\n")}>{g.hosts.length}<div className="small mut" style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.hosts.slice(0, 3).join(", ")}</div></td>
              <td className="small nowrap">{fmtDate(g.first_seen)}<div className="mut">{age(g.first_seen)} days</div></td>
              <td className="small nowrap" style={{ color: g.overdue ? "var(--bad)" : undefined }}>{g.due}{g.dueBasis !== "CAT window" && <div className="mut" title="Due on this IAVM notice's compliance date or CISA KEV due date, earlier than the CAT window">{g.dueBasis}</div>}{g.overdue && <div>past due</div>}</td>
              <td className="small mono" style={{ maxWidth: 200 }}>{g.iavm.length > 0 && <div><b>IAVM</b> {g.iavm.join(", ")}</div>}{g.cves.slice(0, 4).join(", ")}{g.cves.length > 4 && <span className="mut"> +{g.cves.length - 4}</span>}</td>
              <td className="small" style={{ maxWidth: 360 }}>{g.solution.slice(0, 300)}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {groups.length > 1000 && <p className="small mut" style={{ padding: "8px 16px" }}>Showing the first 1,000. Narrow by CAT or host.</p>}
        {!groups.length && <div className="empty">{sum.hosts ? "No vulnerabilities in this view." : "No scans imported."}</div>}
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Hosts</h2>
          <Link className="btn sm" href={sp.history === "1" ? back : `${back}?history=1`}>{sp.history === "1" ? "Current only" : "Include older scans"}</Link>
        </div>
        <div className="tw" style={{ maxHeight: 420 }}><table>
          <thead><tr><th scope="col">Host</th><th scope="col">OS</th><th scope="col">Credentialed</th><th scope="col">Scanned</th><th scope="col" className="num">Critical</th><th scope="col" className="num">High</th><th scope="col" className="num">Medium</th><th scope="col" className="num">Low</th><th scope="col">Scan file</th></tr></thead>
          <tbody>{hosts.map((h) => {
            const a = age(h.scan_end);
            return (
              <tr key={h.id} className={h.superseded ? "dim" : undefined}>
                <td><Link href={q({ host: h.host_key })}>{h.host_key}</Link><div className="small mut">{[h.ip !== h.host_key ? h.ip : "", h.netbios].filter(Boolean).join(" · ")}</div></td>
                <td className="small" style={{ maxWidth: 220 }}>{h.os}</td>
                <td>{h.credentialed ? <Chip v="Yes" tone="ok" /> : <Chip v="No" tone="bad" />}</td>
                <td className="small nowrap" style={{ color: !h.superseded && a != null && a > SCAN_MAX_AGE_DAYS ? "var(--bad)" : undefined }}>{fmtDate(h.scan_end)}<div className="mut">{a} days ago{h.superseded ? " · older" : ""}</div></td>
                <td className="num">{h.crit ? <Chip v={String(h.crit)} tone="bad" /> : 0}</td><td className="num">{h.high}</td><td className="num">{h.med}</td><td className="num">{h.low}</td>
                <td className="small mono">{h.filename}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!hosts.length && <div className="empty">No scans imported. Import a vulnerability scan to see its findings by host and severity, and turn them into POA&amp;M items.</div>}
      </div>

      {imports.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "14px 16px 0", margin: 0 }}>Scan files</h2>
          <div className="tw"><table>
            <thead><tr><th scope="col">File</th><th scope="col">Report</th><th scope="col">Policy</th><th scope="col" className="num">Hosts</th><th scope="col" className="num">Current</th><th scope="col">Imported</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{imports.map((i) => (
              <tr key={i.id}>
                <td className="small mono">{i.filename}</td><td className="small">{i.report_name}</td><td className="small">{i.policy_name}</td>
                <td className="num">{i.hosts}</td><td className="num">{i.current}</td><td className="small nowrap">{fmtDate(i.imported_at)}</td>
                <td>{can(["ISSM", "ISSO", "SO"]) && <form action={deleteScanImport}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="import_id" value={i.id} /><button className="sm danger" aria-label={`Delete scan ${i.filename}`}>Delete</button></form>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}
