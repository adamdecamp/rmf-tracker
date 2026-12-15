import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { canView } from "@/lib/auth";
import { visibleSystems } from "@/lib/portfolio";
import { CDS_BASELINE, interconnectPicture, inboundLinks, AGREEMENTS, STATUSES, DIRECTIONS, METHODS, PARTNER_ATO, IMPACTS, CLASSIFICATIONS, REVIEW_DAYS, type Interconnection } from "@/lib/interconnect";
import { saveInterconnection, deleteInterconnection, reviewInterconnection, interconnectPoams, interconnectToAssessment } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Interconnections" };

const STATE_TONE: Record<string, string> = { Current: "ok", "Review due": "warn", Expiring: "warn", Expired: "bad", Unsigned: "bad", "No agreement": "bad", Disconnected: "" };
const STATUS_TONE: Record<string, string> = { Active: "ok", Planned: "warn", Disconnected: "" };

function IcForm({ sysId, back, c, partners, artifacts }: { sysId: number; back: string; c?: Interconnection | undefined; partners: { id: number; name: string }[]; artifacts: { id: number; title: string }[] }) {
  const opts = (list: readonly string[], blank?: string) => list.map((x) => <option key={x} value={x}>{x || blank}</option>);
  return (
    <form action={saveInterconnection} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{c && <Hidden name="ic_id" value={c.id} />}
      <h2>{c ? `Edit ${c.name}` : "Add an interconnection"}</h2>
      <h3>Partner</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Name"><input name="name" defaultValue={c?.name} required maxLength={300} placeholder="DMA to GCSS-Army logistics feed" /></Field>
        <Field label="Partner system in RAMP" hint="Its name, authorization and impact are then taken from its record"><KeyedSelect name="partner_system_id" defaultValue={c?.partner_system_id ?? ""}><option value="">Not tracked here</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</KeyedSelect></Field>
        <Field label="Partner system"><input name="partner_system" defaultValue={c?.partner_system} maxLength={300} /></Field>
        <Field label="Partner organization"><input name="partner_org" defaultValue={c?.partner_org} maxLength={300} placeholder="PEO EIS" /></Field>
        <Field label="Partner points of contact" hint="Technical and security POCs"><input name="partner_poc" defaultValue={c?.partner_poc} maxLength={500} /></Field>
        <Field label="Partner authorization"><KeyedSelect name="partner_ato" defaultValue={c?.partner_ato ?? "Unknown"}>{opts(PARTNER_ATO)}</KeyedSelect></Field>
        <Field label="Partner ATO expires"><input type="date" name="partner_ato_expiration" defaultValue={c?.partner_ato_expiration ?? ""} /></Field>
        <Field label="Partner impact level"><KeyedSelect name="partner_impact" defaultValue={c?.partner_impact ?? ""}>{opts(IMPACTS, "Unknown")}</KeyedSelect></Field>
        <Field label="Status"><KeyedSelect name="status" defaultValue={c?.status ?? "Active"}>{opts(STATUSES)}</KeyedSelect></Field>
      </div>
      <h3>Connection</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Direction of data flow"><KeyedSelect name="direction" defaultValue={c?.direction ?? "Bidirectional"}>{opts(DIRECTIONS)}</KeyedSelect></Field>
        <Field label="Method"><KeyedSelect name="method" defaultValue={c?.method ?? METHODS[0]}>{opts(METHODS)}</KeyedSelect></Field>
        <Field label="Highest classification exchanged"><KeyedSelect name="classification" defaultValue={c?.classification ?? "Unclassified"}>{opts(CLASSIFICATIONS)}</KeyedSelect></Field>
        <Field label="Data exchanged"><input name="data_types" defaultValue={c?.data_types} maxLength={1000} placeholder="Supply requisitions, status" /></Field>
        <Field label="Ports, protocols and services" hint="Register them on the PPSM tab too"><input name="ports" defaultValue={c?.ports} maxLength={1000} placeholder="TCP/443 HTTPS" /></Field>
        <div>
          <label className="chk"><input type="checkbox" name="pii_shared" defaultChecked={!!c?.pii_shared} /> PII is exchanged</label>
          <label className="chk"><input type="checkbox" name="cds" defaultChecked={!!c?.cds} /> Crosses security domains</label>
        </div>
      </div>
      <div className="grid g2" style={{ gap: 10 }}>
        <Field label="Cross-domain solution" hint="For connections that cross security domains: the product and version"><input name="cds_product" defaultValue={c?.cds_product} maxLength={200} /></Field>
        <Field label="NCDSMO Baseline List" hint="DoDI 8540.01: use a solution from the list, or hold an approved exception"><KeyedSelect name="cds_baseline" defaultValue={c?.cds_baseline ?? ""}><option value="">Not recorded</option>{CDS_BASELINE.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></Field>
      </div>
      <Field label="Security controls for the exchange" hint="Encryption, authentication, firewall rules, monitoring, incident reporting between the parties"><textarea name="security_controls" rows={2} defaultValue={c?.security_controls} maxLength={4000} /></Field>
      <h3>Agreement</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Type"><KeyedSelect name="agreement_type" defaultValue={c?.agreement_type ?? "ISA"}>{opts(AGREEMENTS)}</KeyedSelect></Field>
        <Field label="Reference number"><input name="agreement_ref" defaultValue={c?.agreement_ref} maxLength={200} /></Field>
        <Field label="Signed copy" hint="Upload it on the Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue={c?.artifact_id ?? ""}><option value="">None</option>{artifacts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></Field>
        <Field label="Signed (last signature)"><input type="date" name="signed_date" defaultValue={c?.signed_date ?? ""} /></Field>
        <Field label="Expires" hint="Blank if the agreement has no end date"><input type="date" name="expiration_date" defaultValue={c?.expiration_date ?? ""} /></Field>
        <Field label="Last review" hint={`Reviewed at least every ${REVIEW_DAYS} days`}><input type="date" name="last_review" defaultValue={c?.last_review ?? ""} /></Field>
        <Field label="Our signatory (AO)"><input name="local_signatory" defaultValue={c?.local_signatory} maxLength={300} /></Field>
        <Field label="Partner signatory (AO)"><input name="partner_signatory" defaultValue={c?.partner_signatory} maxLength={300} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} defaultValue={c?.notes} maxLength={4000} /></Field>
      <div className="actions"><button className="pri">{c ? "Save" : "Add"}</button>{c && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Interconnections({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/interconnections`;
  const { list, check, result, summary } = interconnectPicture(sys.id);
  const editing = edit && sp.edit ? list.find((c) => c.id === Number(sp.edit)) : undefined;
  const partners = visibleSystems(u).filter((s) => s.id !== sys.id).map((s) => ({ id: s.id, name: s.acronym ? `${s.name} (${s.acronym})` : s.name }));
  const artifacts = artifactChoices(sys.id, [editing?.artifact_id]);
  const inbound = inboundLinks(sys.id).filter((l) => canView(u, l.system_id));
  const mineFrom = new Set(list.map((c) => c.partner_system_id).filter(Boolean));
  const show = sp.all === "1" ? list : list.filter((c) => c.status !== "Disconnected");
  const hidden = list.length - list.filter((c) => c.status !== "Disconnected").length;
  const form = (c?: Interconnection) => <IcForm key={c?.id ?? "new"} sysId={sys.id} back={back} c={c} partners={partners} artifacts={artifacts} />;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Interconnections" v={summary.total} h={`${summary.active} active · ${summary.planned} planned`} />
        <Kpi l="Without a valid agreement" v={<span style={{ color: summary.noAgreement + summary.expired ? "var(--bad)" : undefined }}>{summary.noAgreement + summary.expired}</span>} h={`${summary.noAgreement} missing or unsigned · ${summary.expired} expired`} />
        <Kpi l="Renewal or review due" v={<span style={{ color: summary.expiring + summary.review ? "var(--warn)" : undefined }}>{summary.expiring + summary.review}</span>} h={`${summary.expiring} expiring within 90 days · ${summary.review} annual review due`} />
        <Kpi l="CA-3 suggests" v={result ? <Chip v={result.result} /> : "—"} h={result ? `${summary.partner} partner authorization issue(s)` : "No active interconnections"} />
      </div>

      {editing ? form(editing) : (
        <div className="grid g2">
          {edit && form()}
          <div>
            <div className="card">
              <h2>Use the register</h2>
              <p className="small">Every connection to a system outside the authorization boundary needs an agreement between the two organizations: usually an Interconnection Security Agreement (ISA) for the technical terms, and an MOU or MOA for responsibilities (NIST SP 800-47 Rev. 1, CA-3). Review agreements at least once a year and renew them before they expire.</p>
              {result?.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{result.finding.slice(0, 700)}</p>}
              <div className="actions">
                {can(["SCA", "ISSM"]) && result && <form action={interconnectToAssessment}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Record as a CA-3 assessment</button></form>}
                {can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]) && summary.action > 0 && <form action={interconnectPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Create POA&amp;M items ({summary.action})</button></form>}
                <a className="btn" href={`/api/systems/${sys.id}/export/interconnections.csv`}>Export register (CSV)</a>
              </div>
            </div>
            {inbound.length > 0 && (
              <div className="card">
                <h2>Recorded by partner systems</h2>
                <p className="small mut">Other systems in RAMP list a connection to this one. Each side should record the connection and reference the same agreement.</p>
                <table className="small"><tbody>{inbound.map((l) => (
                  <tr key={l.id}><td><Link href={`/systems/${l.system_id}/interconnections`}>{l.system_name}</Link></td><td>{l.name}</td><td>{l.agreement_type}{l.expiration_date ? `, expires ${l.expiration_date}` : ""}</td><td>{l.status}</td><td>{mineFrom.has(l.system_id) ? <Chip v="Recorded here" tone="ok" /> : <Chip v="Not recorded here" tone="warn" />}</td></tr>
                ))}</tbody></table>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Register <span className="small mut" style={{ fontWeight: 400 }}>{show.length}</span></h2>
          {hidden > 0 && <Link className="btn sm" href={sp.all === "1" ? back : `${back}?all=1`}>{sp.all === "1" ? "Hide disconnected" : `Show disconnected (${hidden})`}</Link>}
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">Interconnection</th><th scope="col">Partner</th><th scope="col">Connection</th><th scope="col">Agreement</th><th scope="col">Signed / expires</th><th scope="col">Agreement status</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{show.map((c) => {
            const k = check.get(c.id)!;
            return (
              <tr key={c.id} className={c.status === "Disconnected" ? "dim" : undefined}>
                <td className="small"><b>{c.name}</b>{c.data_types && <div className="mut">{c.data_types.slice(0, 100)}</div>}</td>
                <td className="small">{c.linked ? <Link href={`/systems/${c.partner_system_id}/interconnections`}>{c.partner_system}</Link> : c.partner_system}{c.partner_org && <div className="mut">{c.partner_org}</div>}<div className="mut">{c.partner_ato}{c.partner_ato_expiration ? ` to ${c.partner_ato_expiration}` : ""}{c.partner_impact ? ` · ${c.partner_impact}` : ""}</div>{k.partnerIssue && <Chip v="Partner authorization" tone="warn" />}</td>
                <td className="small">{c.direction} · {c.method}<div className="mut">{c.classification}{c.pii_shared ? " · PII" : ""}{c.cds ? ` · cross-domain${c.cds_product ? ` (${c.cds_product})` : ""}` : ""}{c.ports ? ` · ${c.ports.slice(0, 40)}` : ""}</div></td>
                <td className="small">{c.agreement_type || "None"}{c.agreement_ref && <div className="mut mono">{c.agreement_ref}</div>}{c.artifact_id && c.artifact_title && <div><a href={`/api/artifacts/${c.artifact_id}`}>{c.artifact_title}</a></div>}</td>
                <td className="small nowrap">{c.signed_date ?? "—"}<div className="mut">{c.expiration_date ? `to ${c.expiration_date}` : "no end date"}</div>{c.last_review && <div className="mut">reviewed {c.last_review}</div>}</td>
                <td className="small"><Chip v={k.state} tone={STATE_TONE[k.state]} />{k.due && k.state !== "Expired" && <div className="mut">next action {k.due}</div>}{[...k.issues, k.partnerIssue].filter(Boolean).length > 0 && <div className="mut" style={{ maxWidth: 260 }}>{[...k.issues, k.partnerIssue].filter(Boolean).join(" ")}</div>}</td>
                <td><Chip v={c.status} tone={STATUS_TONE[c.status]} /></td>
                <td className="nowrap"><Link className="btn sm" aria-label={`Print the agreement summary for ${c.name}`} href={`/systems/${sys.id}/reports/isa?ic=${c.id}`}>Print</Link>{" "}{edit && <>
                  <Link className="btn sm" aria-label={`Edit ${c.name}`} href={`${back}?edit=${c.id}`}>Edit</Link>{" "}
                  {c.signed_date && c.status !== "Disconnected" && <form action={reviewInterconnection} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="ic_id" value={c.id} /><button className="sm" title="Record that the agreement was reviewed today">Reviewed</button></form>}{" "}
                  {can(["SO", "ISSM", "ISSO"]) && <form action={deleteInterconnection} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="ic_id" value={c.id} /><button className="sm danger" aria-label={`Delete ${c.name}`}>Delete</button></form>}
                </>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!show.length && <div className="empty">No interconnections recorded. If the system exchanges data with anything outside its boundary, add each connection here.</div>}
      </div>
    </>
  );
}
