import type { ReactNode } from "react";
import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { inventoryPicture, inventoryResults, inventoryCoverage, COVERAGE, componentMatches, KINDS, APPROVAL, HW_TYPES, SW_TYPES, EOL_REF_AS_OF, EOL_SOON_DAYS, type Component, type EolStatus } from "@/lib/inventory";
import { saveInventoryItem, deleteComponent, importInventoryCsv, inventoryFromScans, applyEolReference, inventoryPoams, inventoryToAssessment } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Inventory" };

const EOL_TONE: Record<EolStatus, string> = { Unsupported: "bad", Exception: "warn", "Ending soon": "warn", Supported: "ok", Unknown: "" };

function ItemForm({ sysId, back, c, kind }: { sysId: number; back: string; c?: Component; kind: string }) {
  return (
    <form action={saveInventoryItem} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{c && <Hidden name="component_id" value={c.id} />}
      <h2>{c ? `Edit ${c.name}` : "Add a component"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Name" hint="Asset name, or software product name"><input name="name" required defaultValue={c?.name} maxLength={300} /></Field>
        <Field label="Kind"><KeyedSelect name="kind" defaultValue={c?.kind ?? kind}>{KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></Field>
        <Field label="Manufacturer / vendor"><input name="vendor" defaultValue={c?.vendor} maxLength={200} /></Field>
        <Field label="Version" hint="Software version, or hardware firmware"><input name="version" defaultValue={c?.version} maxLength={100} /></Field>
        <Field label="Hardware type" hint="Hardware only"><input name="component_type" list="inv-hw-types" defaultValue={c?.component_type} maxLength={100} /></Field>
        <Field label="Software type" hint="Software only"><input name="software_type" list="inv-sw-types" defaultValue={c?.software_type} maxLength={100} /></Field>
        <Field label="Operating system" hint="Hardware only; used to look up end of support"><input name="os" defaultValue={c?.os} maxLength={300} /></Field>
        <Field label="Model"><input name="model" defaultValue={c?.model} maxLength={200} /></Field>
        <Field label="Serial number"><input name="serial" defaultValue={c?.serial} maxLength={200} /></Field>
        <Field label="IP / FQDN"><input name="ip_or_fqdn" defaultValue={c?.ip_or_fqdn} maxLength={300} /></Field>
        <Field label="Location"><input name="location" defaultValue={c?.location} maxLength={300} /></Field>
        <Field label="Approval status"><input name="approval_status" list="inv-approval" defaultValue={c?.approval_status} maxLength={100} /></Field>
        <Field label="Approval date"><input type="date" name="approval_date" defaultValue={c?.approval_date ?? ""} /></Field>
        <Field label="End of vendor support"><input type="date" name="eol_date" defaultValue={c?.eol_date ?? ""} /></Field>
        <Field label="Extended support until" hint="Paid extension such as ESU or ELS"><input type="date" name="extended_eol_date" defaultValue={c?.extended_eol_date ?? ""} /></Field>
        <Field label="License or contract"><input name="license" defaultValue={c?.license} maxLength={300} /></Field>
      </div>
      <Field label="Support exception" hint="Waiver, AO risk acceptance or support contract that covers use past end of support. Leave blank if none."><input name="support_note" defaultValue={c?.support_note} maxLength={2000} /></Field>
      <Field label="Notes / purpose"><textarea name="notes" rows={2} defaultValue={c?.notes} maxLength={4000} /></Field>
      <div className="actions" style={{ marginBottom: 10 }}>
        <label className="chk"><input type="checkbox" name="public_facing" defaultChecked={!!c?.public_facing} /> Public facing</label>
        <label className="chk"><input type="checkbox" name="virtual_asset" defaultChecked={!!c?.virtual_asset} /> Virtual</label>
        <label className="chk"><input type="checkbox" name="critical_asset" defaultChecked={!!c?.critical_asset} /> Critical asset</label>
      </div>
      <datalist id="inv-hw-types">{HW_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="inv-sw-types">{SW_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="inv-approval">{APPROVAL.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="actions"><button className="pri">{c ? "Save" : "Add"}</button>{c && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Inventory({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/inventory`;
  const p = inventoryPicture(sys.id);
  const res = inventoryResults(sys.id);
  const sum = p.summary;
  const editing = edit && sp.edit ? p.comps.find((c) => c.id === Number(sp.edit)) : undefined;
  const filt = sp.eol && ["Unsupported", "Exception", "Ending soon", "Unknown"].includes(sp.eol) ? sp.eol : "";
  const shown = p.comps.filter((c) => !filt || p.status.get(c.id) === filt);
  const api = `/api/systems/${sys.id}/export`;
  const seolBy = new Map<string, string[]>();
  for (const x of p.seol) seolBy.set(x.host, [...(seolBy.get(x.host) ?? []), x.plugin]);

  const eolCell = (c: Component) => {
    const st = p.status.get(c.id)!, sug = p.suggest.get(c.id);
    return (
      <td className="small nowrap">
        {st !== "Unknown" && <Chip v={st} tone={EOL_TONE[st]} />}
        <div>{c.eol_date ?? (sug ? <span className="mut" title={`Built-in reference: ${sug.product}`}>ref. {sug.eol}</span> : <span className="mut">unknown</span>)}</div>
        {c.extended_eol_date && <div className="mut">ext. {c.extended_eol_date}</div>}
        {c.support_note && <div className="mut" title={c.support_note} style={{ maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis" }}>{c.support_note}</div>}
      </td>
    );
  };
  const rowActions = (c: Component) => edit && (
    <td className="nowrap"><Link className="btn sm" aria-label={`Edit ${c.name}`} href={`${back}?edit=${c.id}`}>Edit</Link> <form action={deleteComponent} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="id" value={c.id} /><button className="sm danger" aria-label={`Delete ${c.name}`}>Delete</button></form></td>
  );
  const hw = shown.filter((c) => c.kind === "Hardware"), sw = shown.filter((c) => c.kind === "Software"), other = shown.filter((c) => c.kind !== "Hardware" && c.kind !== "Software");
  const head = (title: string, n: number, extra?: ReactNode) => (
    <div className="actions" style={{ padding: "14px 16px 0" }}><h2 style={{ margin: 0, flex: 1 }}>{title} <span className="small mut" style={{ fontWeight: 400 }}>{n}</span></h2>{extra}</div>
  );
  const q = (eol: string) => (eol ? `${back}?eol=${encodeURIComponent(eol)}` : back);
  const staleDays = Math.min(365, Math.max(1, Number(sp.stale) || 30));
  const cov = inventoryCoverage(sys.id, staleDays);
  const COV_TONE = { Current: "ok", Stale: "warn", Missing: "bad" } as const;

  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Components" v={sum.hw + sum.sw + sum.other} h={`${sum.hw} hardware · ${sum.sw} software · ${sum.other} other`} />
        <Kpi l="Past end of support" v={<Link href={q("Unsupported")} style={{ color: sum.unsupported ? "var(--bad)" : undefined }}>{sum.unsupported}</Link>} h={`${sum.exception} with extended support or exception · ${sum.soon} ending within ${Math.round(EOL_SOON_DAYS / 30)} months`} />
        <Kpi l="Seen by tools, not in inventory" v={<span style={{ color: sum.unmanaged ? "var(--bad)" : undefined }}>{sum.scanned ? sum.unmanaged : "—"}</span>} h={sum.scanned ? `of ${sum.scanned} host(s) seen by scans and security tools` : "Import scans or connect security tools to check"} />
        <Kpi l="Suggests" v={res.length ? <span className="small">{res.map((r) => <div key={r.control}>{r.control.toUpperCase()} <Chip v={r.result} /></div>)}</span> : "—"} h={sum.unknown ? `${sum.unknown} hardware/software without an end-of-support date` : undefined} />
      </div>

      <p className="small" style={{ margin: "0 0 10px" }}><Link href={`/systems/${sys.id}/inventory/sanitization`}>Media sanitization log (MP-6)</Link>: record drives and devices sanitized or destroyed. <Link href={`/systems/${sys.id}/inventory/maintenance`}>Maintenance log (MA-2)</Link>: record maintenance, remote sessions and off-site repairs. <Link href={`/systems/${sys.id}/inventory/niap`}>IA products and NIAP evaluation (SA-4(7))</Link>: list firewalls, VPNs and other IA products with their NIAP listing. <Link href={`/systems/${sys.id}/inventory/facilities`}>Facilities (PE-3)</Link>: where the system runs, and each area&apos;s approval for classified processing.</p>
      {editing ? <ItemForm key={editing.id} sysId={sys.id} back={back} c={editing} kind={editing.kind} /> : (
        <div className="grid g2">
          {edit && <ItemForm key={`new-${sp.kind === "Software" ? "Software" : "Hardware"}`} sysId={sys.id} back={back} kind={sp.kind === "Software" ? "Software" : "Hardware"} />}
          <div>
            {edit && (
              <form action={importInventoryCsv} className="card">
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                <h2>Import a hardware or software list</h2>
                <p className="small mut">CSV or Excel (.xlsx) with a header row; title rows above it are skipped, and in a workbook the first sheet with a matching header is used. A hardware list needs <b>Asset Name</b> (or Hostname); a software list needs <b>Software Name</b>. Manufacturer or vendor, version, model, serial, OS, IP, location, approval status and date, end-of-support and extended support dates, license, and public-facing, virtual and critical flags are picked up when present. Dates may be YYYY-MM-DD or MM/DD/YYYY. Components already in the inventory are skipped. The exports below re-import.</p>
                <input type="file" name="file" aria-label="Inventory spreadsheet (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
                <button className="pri">Import</button>
              </form>
            )}
            <div className="card">
              <h2>Use the inventory</h2>
              {res.map((r) => r.finding && <p key={r.control} className="small" style={{ whiteSpace: "pre-wrap" }}><b>{r.control.toUpperCase()}:</b> {r.finding.slice(0, 500)}</p>)}
              <div className="actions" style={{ flexWrap: "wrap" }}>
                {edit && sum.suggest > 0 && <form action={applyEolReference}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Fill {sum.suggest} end-of-support date(s) from reference</button></form>}
                {(edit || can(["SCA"])) && sum.unsupported > 0 && <form action={inventoryPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Create POA&amp;M items (SA-22)</button></form>}
                {can(["SCA", "ISSM"]) && <form action={inventoryToAssessment}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Record CM-8 and SA-22 assessment</button></form>}
              </div>
              <p className="small mut" style={{ marginTop: 8 }}>The reference table covers common Windows, SQL Server, Exchange, Office, RHEL and CentOS releases (vendor end of support as of {EOL_REF_AS_OF}, without paid extensions). It only fills blank dates; check them against vendor notices.</p>
              <p className="small"><a href={`${api}/hardware.csv`}>Hardware baseline (CSV)</a> · <a href={`${api}/software.csv`}>Software baseline (CSV)</a></p>
            </div>
          </div>
        </div>
      )}

      {sum.scanned > 0 && p.unmanaged.length > 0 && (
        <div className="card tight">
          {head("Seen by scans and tools, not in the inventory (CM-8(3))", p.unmanaged.length, edit && <form action={inventoryFromScans}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="sm">Add all as hardware</button></form>)}
          <div className="tw" style={{ maxHeight: 300 }}><table>
            <thead><tr><th scope="col">Host</th><th scope="col">IP</th><th scope="col">Operating system</th><th scope="col">Seen by</th></tr></thead>
            <tbody>{p.unmanaged.map((h) => <tr key={h.key}><td>{h.key}</td><td className="mono small">{h.ip}</td><td className="small">{h.os}</td><td className="small">{h.via.join(", ")}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}

      {cov.rows.length > 0 && (
        <section className="card tight" aria-labelledby="h-cov">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 id="h-cov" style={{ margin: 0, flex: 1 }}>Tool coverage of hardware <span className="small mut" style={{ fontWeight: 400 }}>{cov.rows.length}</span></h2>
            <form method="get" className="actions"><label className="small">Stale after <input type="number" name="stale" min={1} max={365} defaultValue={staleDays} style={{ width: 70 }} /> days</label><button className="sm">Apply</button></form>
          </div>
          <p className="small mut" style={{ padding: "0 16px", margin: "6px 0 0" }}>
            Which inventory hardware the security tools have actually seen, and when: a vulnerability scan (RA-5), a configuration check such as STIG or SCAP results (CM-6), and an endpoint agent (SI-4).
            Components match hosts by name, FQDN or IP. &ldquo;Missing&rdquo; means no tool has reported it, which is a coverage gap, not a clean result.
            {" "}{COVERAGE.map((k) => `${k.label}: ${cov.summary[k.key].current} current, ${cov.summary[k.key].stale} stale, ${cov.summary[k.key].missing} missing`).join(" · ")}.
            {" "}Federal civilian agencies under CISA BOD 23-01 enumerate vulnerabilities on every asset every 14 days: {staleDays === 14 ? "this view uses that window." : <Link href={`/systems/${sys.id}/inventory?stale=14#h-cov`}>use a 14-day window</Link>}
          </p>
          <div className="tw" style={{ maxHeight: 420 }}><table>
            <thead><tr><th scope="col">Component</th>{COVERAGE.map((k) => <th scope="col" key={k.key}>{k.label} <span className="mut small">({k.control})</span></th>)}<th scope="col">Seen by</th></tr></thead>
            <tbody>{cov.rows.map((r) => (
              <tr key={r.c.id}>
                <td>{r.c.name}{r.c.ip_or_fqdn && <div className="small mono mut">{r.c.ip_or_fqdn}</div>}</td>
                {COVERAGE.map((k) => (
                  <td key={k.key} className="small nowrap"><Chip v={r.state[k.key]} tone={COV_TONE[r.state[k.key]]} />{r.dates[k.key] && <div className="mut">{r.dates[k.key]!.slice(0, 10)}</div>}{k.key === "vuln" && r.credentialed === false && <div style={{ color: "var(--warn)" }}>uncredentialed</div>}</td>
                ))}
                <td className="small">{r.via.join(", ") || <span className="mut">No tool</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}

      {filt && <div className="note">Showing components that are <b>{filt}</b>. <Link href={back}>Show all</Link></div>}

      <div className="card tight">
        {head("Hardware", hw.length, edit && <Link className="btn sm" href={`${back}?kind=Hardware`}>Add hardware</Link>)}
        <div className="tw"><table>
          <thead><tr><th scope="col">Asset</th><th scope="col">Type</th><th scope="col">Manufacturer / model</th><th scope="col">Operating system</th><th scope="col">Serial</th><th scope="col">Location</th><th scope="col">Approval</th><th scope="col">End of support</th><th scope="col">Scan</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{hw.map((c) => {
            const hosts = p.hosts.filter((h) => componentMatches(c, h));
            const seol = hosts.flatMap((h) => seolBy.get(h.key) ?? []);
            return (
              <tr key={c.id} id={`c-${c.id}`}>
                <td>{c.name}<div className="small mut mono">{c.ip_or_fqdn}</div>{(c.public_facing || c.virtual_asset || c.critical_asset) ? <div className="small mut">{[c.public_facing && "public facing", c.virtual_asset && "virtual", c.critical_asset && "critical"].filter(Boolean).join(" · ")}</div> : null}</td>
                <td className="small">{c.component_type}</td>
                <td className="small">{c.vendor} {c.model}</td>
                <td className="small" style={{ maxWidth: 220 }}>{c.os}{c.version && <div className="mut">FW {c.version}</div>}</td>
                <td className="small mono">{c.serial}</td><td className="small">{c.location}</td><td className="small">{c.approval_status}</td>
                {eolCell(c)}
                <td className="small">{hosts.length ? <>scanned{seol.length > 0 && <div title={seol.join("\n")}><Chip v="Unsupported SW" tone="bad" /></div>}</> : <span className="mut">—</span>}</td>
                {rowActions(c)}
              </tr>
            );
          })}</tbody>
        </table></div>
        {!hw.length && <div className="empty">No hardware{filt ? " in this view" : ""}.</div>}
      </div>

      <div className="card tight">
        {head("Software", sw.length, edit && <Link className="btn sm" href={`${back}?kind=Software`}>Add software</Link>)}
        <div className="tw"><table>
          <thead><tr><th scope="col">Vendor</th><th scope="col">Software</th><th scope="col">Version</th><th scope="col">Type</th><th scope="col">Approval</th><th scope="col">License</th><th scope="col">End of support</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{sw.map((c) => (
            <tr key={c.id} id={`c-${c.id}`}>
              <td className="small">{c.vendor}</td><td>{c.name}{c.critical_asset ? <div className="small mut">critical</div> : null}</td><td className="small mono">{c.version}</td><td className="small">{c.software_type}</td>
              <td className="small">{c.approval_status}{c.approval_date && <div className="mut">{c.approval_date}</div>}</td><td className="small">{c.license}</td>
              {eolCell(c)}{rowActions(c)}
            </tr>
          ))}</tbody>
        </table></div>
        {!sw.length && <div className="empty">No software{filt ? " in this view" : ""}.</div>}
      </div>

      {other.length > 0 && (
        <div className="card tight">
          {head("Services, interconnections and data stores", other.length)}
          <div className="tw"><table>
            <thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Vendor</th><th scope="col">Location</th><th scope="col">Notes</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{other.map((c) => <tr key={c.id}><td>{c.name}</td><td className="small">{c.kind}</td><td className="small">{c.vendor} {c.version}</td><td className="small">{c.location}</td><td className="small">{c.notes.slice(0, 200)}</td>{rowActions(c)}</tr>)}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}
