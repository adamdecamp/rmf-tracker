import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { ppsmPicture, ppsmResults, portText, cleartext, PROTOCOLS, DIRECTIONS, STATUSES, CAL, BOUNDARIES, CLASSIFICATIONS, type PpsEntry } from "@/lib/ppsm";
import { savePps, deletePps, importPpsCsv, ppsFromScans, ppsmToAssessment } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { interconnections, unregisteredPorts, portRefText } from "@/lib/interconnect";

export const metadata = { title: "PPSM" };

const CAL_TONE: Record<string, string> = { Green: "ok", Yellow: "warn", Orange: "warn", Red: "bad", "Not on CAL": "warn" };
const STATUS_TONE: Record<string, string> = { Registered: "ok", "Pending review": "warn", Removed: "" };

function EntryForm({ sysId, back, e }: { sysId: number; back: string; e?: PpsEntry }) {
  return (
    <form action={savePps} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{e && <Hidden name="entry_id" value={e.id} />}
      <h2>{e ? `Edit entry #${e.id}` : "Register a port, protocol or service"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Protocol"><KeyedSelect name="protocol" defaultValue={e?.protocol ?? "TCP"}>{PROTOCOLS.map((p) => <option key={p}>{p}</option>)}</KeyedSelect></Field>
        <Field label="Port(s)" hint={e ? "One port or range" : "443, 8000-8080; several make several entries. Ignored for ICMP, ESP, GRE."}><input name="ports" defaultValue={e ? portText(e).replace("—", "") : ""} placeholder="443" /></Field>
        <Field label="Service"><input name="service" defaultValue={e?.service} placeholder="HTTPS" maxLength={200} /></Field>
        <Field label="Direction" hint="Relative to the system boundary"><KeyedSelect name="direction" defaultValue={e?.direction ?? "Inbound"}>{DIRECTIONS.map((d) => <option key={d}>{d}</option>)}</KeyedSelect></Field>
        <Field label="Boundary crossed"><input name="boundary" list="ppsm-boundaries" defaultValue={e?.boundary} maxLength={200} /></Field>
        <Field label="PPSM CAL" hint="Color the current CAL gives this PPS at that boundary"><KeyedSelect name="cal" defaultValue={e?.cal ?? "Not checked"}>{CAL.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></Field>
        <Field label="Remote end" hint="Networks, systems or CSP on the other side"><input name="remote" defaultValue={e?.remote} maxLength={2000} /></Field>
        <Field label="Hosts" hint="Blank for all hosts; short names match FQDNs"><input name="hosts" defaultValue={e?.hosts} maxLength={2000} placeholder="web01, web02" /></Field>
        <Field label="Status"><KeyedSelect name="status" defaultValue={e?.status ?? "Registered"}>{STATUSES.map((st) => <option key={st}>{st}</option>)}</KeyedSelect></Field>
        <Field label="Data type"><input name="data_type" defaultValue={e?.data_type} maxLength={200} placeholder="Web content, logs, email" /></Field>
        <Field label="Classification"><input name="classification" list="ppsm-class" defaultValue={e?.classification ?? "Unclassified"} maxLength={60} /></Field>
        <Field label="Registration no." hint="PPSM registry or eMASS PPS ID"><input name="registration" defaultValue={e?.registration} maxLength={100} /></Field>
      </div>
      <Field label="Purpose / justification"><textarea name="purpose" rows={2} defaultValue={e?.purpose} required maxLength={4000} /></Field>
      <datalist id="ppsm-boundaries">{BOUNDARIES.map((b) => <option key={b} value={b} />)}</datalist>
      <datalist id="ppsm-class">{CLASSIFICATIONS.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="actions"><button className="pri">{e ? "Save" : "Add"}</button>{e && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Ppsm({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/ppsm`;
  const { entries, cmp, summary, problems } = ppsmPicture(sys.id);
  // Ports named on live interconnections that no registry entry in use covers (DoDI 8551.01); checked once the registry has entries.
  const icGaps = entries.some((e) => e.status !== "Removed")
    ? interconnections(sys.id).filter((c) => c.status !== "Disconnected").flatMap((c) => unregisteredPorts(c.ports, entries).map((r) => ({ port: portRefText(r), ic: c })))
    : [];
  const [res] = ppsmResults(sys.id);
  const editing = edit && sp.edit ? entries.find((e) => e.id === Number(sp.edit)) : undefined;
  const show = sp.removed === "1" ? entries : entries.filter((e) => e.status !== "Removed");
  const removed = entries.length - entries.filter((e) => e.status !== "Removed").length;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Registered PPS" v={summary.active} h={`${summary.pending} pending review · ${summary.unchecked} CAL not checked`} />
        <Kpi l="Listening, not registered" v={<span style={{ color: summary.undeclared ? "var(--bad)" : undefined }}>{summary.scanned ? summary.undeclared : "—"}</span>} h={summary.scanned ? `on ${summary.undeclaredHosts} of ${summary.scanned} scanned host(s)` : "Import ACAS/Nessus scans to check"} />
        <Kpi l="Banned by CAL (Red)" v={<span style={{ color: summary.red ? "var(--bad)" : undefined }}>{summary.red}</span>} h="Registered entries marked Red" />
        <Kpi l="CM-7 suggests" v={res ? <Chip v={res.result} /> : "—"} h={res ? "From registry and current scans" : "No registry or scans"} />
      </div>
      {summary.withoutPorts > 0 && <div className="note">{summary.withoutPorts} current scan host(s) were imported before port tracking and are left out of the comparison. Import their .nessus files again to include them.</div>}

      {editing ? <EntryForm key={editing.id} sysId={sys.id} back={back} e={editing} /> : (
        <div className="grid g2">
          {edit && <EntryForm sysId={sys.id} back={back} />}
          <div>
            {edit && (
              <form action={importPpsCsv} className="card">
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                <h2>Import a PPSM spreadsheet</h2>
                <p className="small mut">CSV or Excel (.xlsx) with a header row; title rows above it are skipped, and in a workbook the first sheet with a matching header is used. Needs <b>Port</b> and <b>Protocol</b> columns; Service, Direction, Boundary, Remote, Hosts, Purpose, Data Type, Classification, CAL and Registration are picked up when present. A cell like &quot;80, 443&quot; or &quot;TCP/UDP&quot; becomes one entry each. The registry CSV export below re-imports as is.</p>
                <input type="file" name="file" aria-label="Ports, protocols and services spreadsheet (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
                <label className="chk"><input type="checkbox" name="replace" /> Replace the current registry</label>
                <button className="pri">Import</button>
              </form>
            )}
            <div className="card">
              <h2>Use the registry</h2>
              <p className="small">PPSM registration (DoDI 8551.01) records every port, protocol and service that crosses the system boundary, with its justification and the PPSM Category Assurance List (CAL) result. CM-7 is checked by comparing it with what scans see listening.</p>
              {res?.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{res.finding.slice(0, 600)}</p>}
              <div className="actions">
                {can(["SCA", "ISSM"]) && <form action={ppsmToAssessment}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Record as a CM-7 assessment</button></form>}
                <a className="btn" href={`/api/systems/${sys.id}/export/ppsm.csv`}>Export registry (CSV)</a>
              </div>
            </div>
          </div>
        </div>
      )}

      {icGaps.length > 0 && (
        <div className="card">
          <h2>Named on interconnections, not registered <span className="small mut" style={{ fontWeight: 400 }}>{icGaps.length}</span></h2>
          <p className="small mut" style={{ marginTop: 0 }}>Ports an interconnection says it uses that no registry entry covers. Register each one at the boundary it crosses, or correct the interconnection record.</p>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{icGaps.map((g, i) => <li key={i}><span className="mono">{g.port}</span>: <Link href={`/systems/${sys.id}/interconnections?edit=${g.ic.id}`}>{g.ic.name}</Link></li>)}</ul>
        </div>
      )}

      {summary.scanned > 0 && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Listening but not registered <span className="small mut" style={{ fontWeight: 400 }}>{cmp.undeclared.length}</span></h2>
            {edit && cmp.undeclared.length > 0 && <form action={ppsFromScans}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="sm">Add all as Pending review</button></form>}
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>TCP and UDP ports any plugin reported on in each host&apos;s current ACAS/Nessus scan. A registered Inbound or Bidirectional entry covers a port when the protocol and port match and the host is listed (or the entry lists no hosts). Either register the service with a justification or disable it.</p>
          {cmp.undeclared.length ? (
            <div className="tw" style={{ maxHeight: 380 }}><table>
              <thead><tr><th scope="col">Protocol</th><th scope="col" className="num">Port</th><th scope="col">Service (scanner)</th><th scope="col">Hosts</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{cmp.undeclared.map((o) => {
                const ct = cleartext({ port_low: o.port, port_high: o.port, protocol: o.protocol });
                return (
                  <tr key={`${o.protocol}/${o.port}`}>
                    <td>{o.protocol}</td><td className="num mono">{o.port}</td>
                    <td className="small">{o.service || <span className="mut">unknown</span>}{ct.length > 0 && <div><Chip v="Cleartext" tone="warn" /></div>}</td>
                    <td className="small" title={o.hosts.join("\n")}>{o.hosts.slice(0, 6).join(", ")}{o.hosts.length > 6 && <span className="mut"> +{o.hosts.length - 6}</span>}</td>
                    <td>{edit && <form action={ppsFromScans}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="only" value={`${o.protocol}/${o.port}`} /><button className="sm">Add</button></form>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          ) : <div className="empty">Every listening port in current scans is registered.</div>}
        </div>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Registry <span className="small mut" style={{ fontWeight: 400 }}>{show.length}</span></h2>
          {removed > 0 && <Link className="btn sm" href={sp.removed === "1" ? back : `${back}?removed=1`}>{sp.removed === "1" ? "Hide removed" : `Show removed (${removed})`}</Link>}
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">Protocol</th><th scope="col" className="num">Port(s)</th><th scope="col">Service</th><th scope="col">Direction</th><th scope="col">Boundary</th><th scope="col">CAL</th><th scope="col">Hosts</th><th scope="col">Purpose</th><th scope="col">Status</th><th scope="col">Seen listening</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{show.map((e) => {
            const seen = cmp.seen.get(e.id) ?? [], ct = cleartext(e), probs = problems.get(e.id) ?? [];
            return (
              <tr key={e.id} className={e.status === "Removed" ? "dim" : undefined}>
                <td>{e.protocol}</td><td className="num mono nowrap">{portText(e)}</td>
                <td className="small">{e.service}{ct.length > 0 && <div title={`Cleartext: ${ct.join(", ")}. Encrypt across the boundary (SC-8) or record the CAL mitigation.`}><Chip v="Cleartext" tone="warn" /></div>}</td>
                <td className="small">{e.direction}</td>
                <td className="small">{e.boundary}{e.remote && <div className="mut">{e.remote.slice(0, 80)}</div>}{probs.map((p, i) => <div key={i} style={{ color: "var(--warn)", maxWidth: 260 }}>{p}</div>)}</td>
                <td><Chip v={e.cal} tone={CAL_TONE[e.cal]} /></td>
                <td className="small" style={{ maxWidth: 160 }}>{e.hosts || <span className="mut">All</span>}</td>
                <td className="small" style={{ maxWidth: 300 }}>{e.purpose.slice(0, 200)}{e.registration && <div className="mut mono">{e.registration}</div>}</td>
                <td><Chip v={e.status} tone={STATUS_TONE[e.status]} /><div className="small mut">{e.source}</div></td>
                <td className="small" title={seen.join("\n")}>{summary.scanned ? (seen.length ? `${seen.length} host(s)` : e.direction === "Outbound" || portText(e) === "—" ? <span className="mut">n/a</span> : <span className="mut">not seen</span>) : <span className="mut">no scans</span>}</td>
                <td className="nowrap">{edit && <><Link className="btn sm" aria-label={`Edit ${e.protocol} ${e.service}`} href={`${back}?edit=${e.id}`}>Edit</Link> <form action={deletePps} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="entry_id" value={e.id} /><button className="sm danger" aria-label={`Delete ${e.protocol} ${e.service}`}>Delete</button></form></>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!show.length && <div className="empty">No ports, protocols or services registered yet.</div>}
      </div>
    </>
  );
}
