import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { getControl, statementText, renderProse, type Param, type StatementItem, type Objective } from "@/lib/catalog";
import { systemControls } from "@/lib/systems";
import { IMPL_STATUSES, CONTROL_TYPES } from "@/lib/rmf";
import { ztForControl } from "@/lib/zt";
import { fedrampFor } from "@/lib/fedramp-baselines";
import { dhsFor, dhsData } from "@/lib/dhs-baselines";
import { cmsFor } from "@/lib/cms-ars";
import { freqDays } from "@/lib/agency-frequency-core";
import { moduleOn } from "@/lib/modules";
import { attackData } from "@/lib/attack";
import { techniquesByControl, mappingId } from "@/lib/attack-core";
import { cnssiRow } from "@/lib/cnssi";
import { cnssiWhy, type Level as CnssiLevel } from "@/lib/cnssi-core";
import { registrationPicture, registration } from "@/lib/registration";
import { fr26 } from "@/lib/fedramp26";
import { frProfile, frCtl, frKsis, frRules } from "@/lib/fedramp26-core";
import { auditEvidence, CONTROL_MAP } from "@/lib/audit-status";
import { updateControl, tailorControl, uploadArtifact, copyStatementsAction } from "@/app/actions";
import { copiedSource, statementOffers, copyKey, pickValue, excerpt } from "@/lib/statement-copy";
import { bareId, revName } from "@/lib/rev";
import { currentFindings, effSeverity, catOf } from "@/lib/stig";
import { scanResults, scanSummary, vulnsByPlugin } from "@/lib/scan";
import { ppsmResults, ppsmPicture } from "@/lib/ppsm";
import { inventoryResults } from "@/lib/inventory";
import { privacyResults, PRIVACY_CONTROLS } from "@/lib/privacy";
import { interconnectPicture } from "@/lib/interconnect";
import { cadenceForControl } from "@/lib/reviews";
import { providerOptionsFor } from "@/lib/crm";
import { Back, Chip, Flash, Hidden, Select, fmtDate } from "@/components/ui";
import { requestsFor } from "@/lib/evidence";
import { Discussion } from "@/components/Discussion";
import { coverageForControl, stateOf as policyState } from "@/lib/policies";
import { OwnerPicker } from "@/components/OwnerPicker";
import { AiDraftButton } from "@/components/AiDraftButton";
import { aiReady, aiConfig } from "@/lib/ai-draft";

import { cryptoPicture, isCryptoPlugin } from "@/lib/crypto";
import { sanitizationPicture } from "@/lib/sanitize";
import { maintenancePicture, maintenanceControlLine, MAINT_CONTROLS } from "@/lib/maintenance";
import { orgParams } from "@/lib/params";
import { systemDirectives } from "@/lib/directives";
import { iaPicture } from "@/lib/niap";
import { personnelCounts, personnelControlLine, PERSONNEL_CONTROLS } from "@/lib/personnel";
import { certPicture, certControlLine, CERT_CONTROLS } from "@/lib/certs";
import { facilityPicture, facilityControlLine, FACILITY_CONTROLS } from "@/lib/facility";
import { statementQuality } from "@/lib/statement-quality";
import { ISSUES } from "@/lib/statement-quality-core";
export async function generateMetadata({ params }: { params: Promise<{ cid: string }> }) { const cid = decodeURIComponent((await params).cid); return { title: getControl(cid)?.label ?? cid.toUpperCase() }; }

export default async function ControlPage({ params, searchParams }: { params: Promise<{ id: string; cid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { cid } = await params;
  const { u, sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const c = getControl(cid);
  const row = systemControls(sys.id, "AND sc.control_id = ?", cid)[0];
  if (!c || !row) notFound();
  const back = `/systems/${sys.id}/controls/${cid}`;
  const ps: Param[] = JSON.parse(c.params);
  const values: Record<string, string> = JSON.parse(row.param_values);
  const orgVals = orgParams(sys.control_rev);
  const smt: StatementItem | null = JSON.parse(c.statement);
  const objectives: Objective[] = JSON.parse(c.objectives);
  const providers = all<{ id: number; name: string; impl_status: string; assess_status: string }>(
    // Live providers, and a decommissioned one only while this control still inherits from it (then named as such).
    `SELECT s.id, s.name || CASE WHEN s.disposed_at IS NOT NULL THEN ' (decommissioned)' ELSE '' END AS name, sc.impl_status, sc.assess_status
     FROM systems s JOIN system_controls sc ON sc.system_id = s.id
     WHERE s.is_ccp = 1 AND s.id <> ? AND sc.control_id = ? AND sc.offered_as_common = 1
       AND (s.disposed_at IS NULL OR s.id = (SELECT inherited_from FROM system_controls WHERE system_id = ? AND control_id = ?))`, sys.id, cid, sys.id, cid);
  const results = all<{ assessment_id: number; name: string; objective_id: string; result: string; finding: string; assessed_at: string }>(
    "SELECT r.*, a.name FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id WHERE a.system_id = ? AND r.control_id = ? ORDER BY r.assessed_at DESC", sys.id, cid);
  const poams = all<{ id: number; weakness: string; status: string; severity: string; scheduled_completion: string | null }>("SELECT * FROM poam_items WHERE system_id = ? AND control_id = ? ORDER BY id DESC", sys.id, cid);
  const arts = all<{ id: number; title: string; filename: string; uploaded_at: string; sha256: string }>("SELECT * FROM artifacts WHERE system_id = ? AND control_id = ? AND superseded_at IS NULL ORDER BY id DESC", sys.id, cid);
  const reqs = requestsFor(sys.id, { control: cid });
  const stig = currentFindings(sys.id, { control: cid });
  const stigOpen = stig.filter((f) => f.status === "Open");
  const scanRes = ["ra-5", "ra-5.5", "si-2"].includes(bareId(cid)) ? scanResults(sys.id).find((r) => r.control === bareId(cid)) : undefined;
  const scanSum = scanRes ? scanSummary(sys.id) : undefined;
  const ppsRes = bareId(cid) === "cm-7" ? ppsmResults(sys.id)[0] : undefined;
  const ppsSum = bareId(cid) === "cm-7" ? ppsmPicture(sys.id).summary : undefined;
  const invRes = ["cm-8", "sa-22"].includes(bareId(cid)) ? inventoryResults(sys.id).find((r) => r.control === bareId(cid)) ?? null : undefined;
  const privRes = sys.control_rev === "rev5" && (PRIVACY_CONTROLS as readonly string[]).includes(bareId(cid)) ? privacyResults(sys.id).find((r) => r.control === bareId(cid)) ?? null : undefined;
  const icPic = bareId(cid) === "ca-3" ? interconnectPicture(sys.id) : undefined;
  const CRYPTO_USES: Record<string, string[]> = { "sc-13": [], "sc-12": ["Key establishment and management"], "sc-8": ["Data in transit", "Remote access"], "sc-8.1": ["Data in transit", "Remote access"], "sc-28": ["Data at rest"], "sc-28.1": ["Data at rest"] };
  const cryptoUses = CRYPTO_USES[bareId(cid)];
  const san = ["mp-6", "mp-6.1"].includes(bareId(cid)) ? sanitizationPicture(sys.id).summary : null;
  const maint = (MAINT_CONTROLS as readonly string[]).includes(bareId(cid)) ? maintenancePicture(sys.id).summary : null;
  const psCounts = (PERSONNEL_CONTROLS as readonly string[]).includes(bareId(cid)) ? personnelCounts(sys.id) : null;
  const certSum = (CERT_CONTROLS as readonly string[]).includes(bareId(cid)) ? certPicture(sys.id).summary : null;
  const facPic = (FACILITY_CONTROLS as readonly string[]).includes(bareId(cid)) ? facilityPicture(sys.id) : null;
  const dirs = bareId(cid) === "si-5" ? systemDirectives(sys.id) : null;
  const ia = ["sa-4", "sa-4.7"].includes(bareId(cid)) ? iaPicture(sys.id) : null;
  const cryptoPic = cryptoUses ? cryptoPicture(sys.id) : undefined;
  const cryptoRows = cryptoPic && cryptoUses.length ? cryptoPic.list.filter((c) => c.status === "In use" && cryptoUses.includes(c.use)) : [];
  const cryptoScan = cryptoPic && !cryptoUses.length ? vulnsByPlugin(sys.id).filter((g) => isCryptoPlugin(g.plugin_name)).length : 0;
  const cadence = cadenceForControl(sys.id, bareId(cid));
  const pol = coverageForControl(cid);
  const zt = ztForControl(cid);
  const attackFor = moduleOn("threats") ? techniquesByControl(attackData()).get(mappingId(cid)) ?? [] : [];
  const fr = c.rev === "rev5" ? fedrampFor(sys.baseline, cid) : null;
  const dhs = c.rev === "rev5" && moduleOn("dhs") ? dhsFor(sys.baseline, cid) : null;
  const dhsCols = dhs ? dhsData().columns : null;
  const cms = c.rev === "rev5" && moduleOn("cms") ? cmsFor(sys.baseline, cid) : null;
  // CNSSI 1253 Appendix D marks, shown for Rev. 5 national security systems (or ones on a CNSSI baseline).
  const nssSys = c.rev === "rev5" && (!!sys.baseline?.startsWith("cnssi-") || !!registrationPicture(sys.id).reg.nss);
  const cn = nssSys ? cnssiRow(cid) : undefined;
  const lv = (v: string | null): CnssiLevel | null => (v === "Low" || v === "Moderate" || v === "High" ? v : null);
  const cia = { c: lv(sys.conf), i: lv(sys.integ), a: lv(sys.avail) };
  const why = nssSys ? cnssiWhy(cn, cia) : [];
  // FedRAMP Consolidated Rules for 2026: shown for a system with a FedRAMP certification profile or a FedRAMP baseline.
  const regFr = registration(sys.id);
  const frProf = frProfile(regFr.fr_type, regFr.fr_path, regFr.fr_class);
  const frShow = !!(regFr.fr_type || regFr.fr_path || regFr.fr_class || sys.baseline?.startsWith("fedramp-"));
  const bare = bareId(cid);
  const fr26Ctl = frShow ? frCtl(fr26(), bare) : null;
  const fr26Ctls = fr26Ctl ? fr26Ctl.byClass.filter((v) => !frProf || v.cls === frProf.cls) : [];
  const fr26Ksi = frShow ? frKsis(fr26(), frProf?.cls ?? null).filter((k) => k.controls.includes(bare)) : [];
  const frPv: Record<string, string> = (() => { try { return JSON.parse(row?.param_values || "{}"); } catch { return {}; } })();
  const frHere = (id: string, v: string) => { const h = (frPv[id] ?? "").trim(); return !h ? "(blank here)" : h === v.trim() ? "(same here)" : "(differs here)"; };
  const fr26Rules = frShow && frProf ? frRules(fr26(), frProf).filter((r) => r.controls.includes(bare)) : [];
  const rapMap = CONTROL_MAP.find((m) => m.control === bareId(cid));
  const rap = rapMap ? auditEvidence(sys.id).controls.find((x) => x.control === bareId(cid)) : undefined;
  const inheritors = sys.is_ccp ? get<{ n: number }>("SELECT COUNT(*) n FROM system_controls WHERE inherited_from = ? AND control_id = ?", sys.id, cid)?.n ?? 0 : 0;
  // A statement copied from elsewhere says so until it is reviewed; a control with none can start from one.
  const copied = await copiedSource(u, row.copied_from, cid);
  const offers = edit && !!row.included && !row.impl_statement.trim() ? statementOffers(u, sys.id, cid) : null;
  const pick = (from: string) => pickValue({ control_id: cid, key: copyKey(from, row.impl_statement) });
  const quality = row.included ? (await statementQuality(sys.id)).findings.find((f) => f.control_id === cid) : undefined;
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/controls`}>← Controls</Link></p>
      <div className="head">
        <div>
          <h2 className="doc-title"><span className="mono">{c.label}</span> {c.title}</h2>
          <div className="sub actions">
            <Chip v={row.included ? row.control_type : "Tailored out"} tone="info" /><Chip v={row.inherited_status ?? row.impl_status} /><Chip v={row.inherited_assess ?? row.assess_status} />
            <span className="small">Origin: {row.origin}</span>{c.parent_id && <Link className="small" href={`/systems/${sys.id}/controls/${c.parent_id}`}>Base control {c.parent_id.toUpperCase()}</Link>}
            {c.impl_level && <span className="small mut">Implementation level: {c.impl_level}</span>}
            <span className="small mut">{revName(c.rev)}</span>
          </div>
        </div>
      </div>
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>Control statement</h2>
            <div className="stmt">{statementText(smt, ps, values)}</div>
            {c.guidance && <details style={{ marginTop: 10 }}><summary className="small">Discussion</summary><p className="small" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{renderProse(c.guidance, ps)}</p></details>}
          </div>

          <form action={updateControl} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="control_id" value={cid} /><Hidden name="seen_at" value={(row as { updated_at?: string | null }).updated_at ?? ""} />
            <h2>Implementation (S-4, I-1, I-2)</h2>
            <div className="row">
              <label className="f">Implementation status<Select name="impl_status" required value={row.impl_status} options={IMPL_STATUSES} /></label>
              <label className="f">Control type<Select name="control_type" required value={row.control_type} options={CONTROL_TYPES} /></label>
              <label className="f">Inherited from (common/hybrid)<Select name="inherited_from" value={row.provider_id ? `ext:${row.provider_id}` : row.inherited_from} options={[...providers.map((p) => ({ v: p.id, l: `${p.name} (${p.impl_status})` })), ...providerOptionsFor(sys.id)]} /></label>
            </div>
            {(row.customer_responsibility || row.provider_statement) && <div className="note">{row.provider_statement && <div><b>Provider implementation:</b> <span style={{ whiteSpace: "pre-wrap" }}>{row.provider_statement}</span></div>}{row.customer_responsibility && <div><b>Customer responsibility (from the CRM):</b> <span style={{ whiteSpace: "pre-wrap" }}>{row.customer_responsibility}</span></div>}</div>}
            {row.control_type === "Common" && row.provider_name && !row.provider_id && <div className="note">Inherited from <b>{row.provider_name}</b>: provider reports <b>{row.inherited_status}</b> / <b>{row.inherited_assess}</b>. Those values drive this system's status.</div>}
            {ps.length > 0 && (
              <details open={ps.some((p) => !values[p.id])}>
                <summary>Organization-defined parameters ({ps.filter((p) => values[p.id]).length}/{ps.length} set)</summary>
                <div style={{ marginTop: 8 }}>{ps.map((p) => (
                  <label key={p.id} className="f">
                    <span><span className="mono">{p.id}</span> — {p.label}</span>
                    {p.choices ? <input name={`param:${p.id}`} defaultValue={values[p.id] ?? ""} list={`dl-${p.id}`} placeholder={orgVals.get(p.id)?.value ? `Organization value: ${orgVals.get(p.id)!.value}` : `Select ${p.howMany === "one-or-more" ? "one or more" : "one"}: ${p.choices.join("; ")}`} disabled={!edit} />
                      : <input name={`param:${p.id}`} defaultValue={values[p.id] ?? ""} placeholder={orgVals.get(p.id)?.value ? `Organization value: ${orgVals.get(p.id)!.value}` : p.guideline ?? p.label} disabled={!edit} />}
                    {p.choices && <datalist id={`dl-${p.id}`}>{p.choices.map((x) => <option key={x} value={x} />)}</datalist>}
                  </label>
                ))}</div>
              </details>
            )}
            {copied && (
              <div className="note">
                The statement below was copied from {copied.href ? <Link href={copied.href}><b>{copied.name}</b></Link> : <b>{copied.name}</b>} on {fmtDate(row.copied_at)} and has not been reviewed for this system. Read it against the control statement above. This note goes when the statement is changed, or when it is saved as reviewed.
                {edit && <label className="chk" style={{ margin: "6px 0 0" }}><input type="checkbox" name="copy_reviewed" /> Reviewed: the statement is right for this system as it stands</label>}
              </div>
            )}
            <label className="f">Implementation statement<textarea name="impl_statement" defaultValue={row.impl_statement} style={{ minHeight: 160 }} disabled={!edit} placeholder="Describe how the control is implemented: who, what, how, where, and how often." /></label>
            {quality && (
              <div className="note small" role="note">
                <b>Statement check:</b> {quality.issues.map((i) => ISSUES[i].why).join(" ")} <Link href={`/systems/${sys.id}/implement/quality`}>About these checks</Link>
              </div>
            )}
            {edit && !!row.included && aiReady() && <AiDraftButton systemId={sys.id} controlId={cid} model={aiConfig().model} />}
            <div className="row">
              <label className="f">Responsible role<input name="responsible_role" defaultValue={row.responsible_role} disabled={!edit} /></label>
              <label className="f">Planned completion<input type="date" name="planned_date" defaultValue={row.planned_date ?? ""} disabled={!edit} /></label>
              <label className="f">Assessment frequency (days)<input type="number" min={1} name="assess_frequency_days" defaultValue={row.assess_frequency_days} disabled={!edit} /></label>
            </div>
            {!!sys.is_ccp && <label className="chk"><input type="checkbox" name="offered_as_common" defaultChecked={!!row.offered_as_common} disabled={!edit} /> Offer this control as a common control for other systems to inherit {inheritors > 0 && <span className="mut">({inheritors} system(s) inherit it)</span>}</label>}
            {edit && <button className="pri">Save implementation</button>}
          </form>

          {offers && (offers.org || offers.groups.length > 0) && (
            <div className="card">
              <h2>Statements to start from</h2>
              <p className="small mut" style={{ marginTop: 0 }}>This control has no statement yet. Using one of these copies it here, marked for review, for you to fit to this system. Nothing else about the control changes.</p>
              {[
                ...(offers.org ? [{ key: "org", source: "org", who: "The organization's standard statement", use: "Use the organization's statement", note: offers.org.note, text: offers.org.statement }] : []),
                ...offers.groups.map((g) => ({
                  key: `s${g.systems[0].id}`, source: String(g.systems[0].id), note: "", text: g.statement, use: `Use the statement from ${g.systems[0].name}`,
                  who: `${g.systems.slice(0, 4).map((x) => x.name).join(", ")}${g.systems.length > 4 ? ` and ${g.systems.length - 4} more` : ""}${g.systems.length > 1 ? ` (${g.systems.length} systems word it this way)` : ""}`,
                })),
              ].map((o) => (
                <form key={o.key} action={copyStatementsAction} style={{ borderTop: "1px solid var(--line)", paddingTop: 8, marginTop: 8 }}>
                  <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="source" value={o.source} /><Hidden name="ids" value={pick(o.text)} />
                  <p className="small" style={{ margin: "0 0 4px" }}><b>{o.who}</b>{o.note && <span className="mut"> · {o.note}</span>}</p>
                  {o.text.trim().length > 700
                    ? <details><summary className="small">{excerpt(o.text, 300)}</summary><div className="stmt small" style={{ marginTop: 6 }}>{o.text.trim()}</div></details>
                    : <div className="stmt small">{o.text.trim()}</div>}
                  <div className="actions" style={{ marginTop: 6 }}><button className="sm">{o.use}</button></div>
                </form>
              ))}
              {offers.more > 0 && <p className="small mut" style={{ marginBottom: 0 }}>{offers.more} more system{offers.more === 1 ? " words" : "s word"} it another way. <Link href={`/systems/${sys.id}/controls/copy`}>Copy statements</Link> lists every system you can copy from.</p>}
            </div>
          )}

          {objectives.length > 0 && (
            <div className="card">
              <h2>Assessment objectives (SP 800-53A)</h2>
              <table className="small"><thead className="sr-only"><tr><th scope="col">Objective</th><th scope="col">Determination statement</th><th scope="col">Result</th></tr></thead><tbody>{objectives.filter((o) => o.prose).map((o) => (
                <tr key={o.id}><td className="mono nowrap" style={{ paddingLeft: 10 + o.depth * 14 }}>{o.label}</td><td>{renderProse(o.prose, ps, values)}</td>
                  <td>{(() => { const r = results.find((x) => x.objective_id === o.id); return r ? <Chip v={r.result} /> : null; })()}</td></tr>
              ))}</tbody></table>
            </div>
          )}
          <Discussion u={u} systemId={sys.id} entity="control" record={cid} back={back} label={c.label} />
        </div>

        <div>
          <OwnerPicker systemId={sys.id} back={back} kind="control" controlId={cid} ownerId={row.owner_id ?? null} canEdit={edit} what="control" />
          <form action={tailorControl} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="control_id" value={cid} />
            <h2>Tailoring (S-2)</h2>
            <label className="f">Justification<textarea name="tailoring_justification" defaultValue={row.tailoring_justification} disabled={!edit} style={{ minHeight: 60 }} /></label>
            {edit && <div className="actions">
              {row.included ? <button name="included" value="0" className="danger">Tailor out</button> : <button name="included" value="1">Tailor back in</button>}
              {row.origin !== "baseline" && <><Hidden name="included" value={row.included} /><button name="op" value="delete" className="danger sm">Remove from system</button></>}
            </div>}
          </form>

          {dhs && dhsCols && (
            <div className="card">
              <h2>DHS 4300A {dhs.level}</h2>
              {!dhs.inBaseline && <div className="note small">Not in the DHS {dhs.level} baseline; added to this system some other way.</div>}
              {dhs.removed && <div className="note small" style={{ whiteSpace: "pre-wrap" }}><b>DHS removed this control from its baseline:</b> {dhs.removed}</div>}
              {dhs.core && <p className="small"><b>DHS core control:</b> reviewed, updated and assessed every year{row.assess_frequency_days > 365 && <span style={{ color: "var(--warn)" }}> (this system assesses it every {row.assess_frequency_days} days)</span>}.{dhs.coreJustification && <span className="mut" style={{ whiteSpace: "pre-wrap" }}> {dhs.coreJustification}</span>}</p>}
              {dhs.tier1 && <><p className="small" style={{ marginBottom: 4 }}><b>{dhsCols.tier1}</b></p><div className="small mono" style={{ whiteSpace: "pre-wrap" }}>{dhs.tier1}</div></>}
              {dhs.values && <><p className="small" style={{ margin: "8px 0 4px" }}><b>{dhsCols.values}</b></p><div className="small mono" style={{ whiteSpace: "pre-wrap" }}>{dhs.values}</div></>}
              {dhs.assign && <details style={{ marginTop: 8 }}><summary className="small">{dhsCols.assign}</summary><p className="small" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{dhs.assign}</p></details>}
              {!dhs.tier1 && !dhs.values && !dhs.assign && !dhs.core && <p className="small mut">Attachment CC sets no DHS values for this control at {dhs.level}.</p>}
              <p className="small mut" style={{ marginTop: 8 }}>From DHS 4300A Attachment CC (DHS&apos;s 800-53 Rev. 5 baselines and parameter values), as DHS gives them; check your Component CISO office for the values in force. Enter them in the parameters above where they apply, or record your Component&apos;s values once on <Link href={`/catalog/parameters?rev=rev5&family=${c.family_id}&dhs=${dhs.level.toLowerCase()}`}>SP 800-53 parameter values</Link> for every system to fill from.</p>
            </div>
          )}

          {cms && (
            <div className="card">
              <h2>CMS ARS {cms.version} {cms.level}</h2>
              {!cms.inBaseline && <div className="note small">Not in the CMS {cms.level} baseline{cms.selectedAt.length ? ` (the ARS marks it ${cms.selectedAt.join(", ")})` : ""}; added to this system some other way.</div>}
              <p className="small" style={{ marginTop: 0 }}>
                {cms.review && <><b>Review:</b> {cms.review}. </>}{cms.assess && <><b>Assess:</b> {cms.assess}{freqDays(cms.assess) && freqDays(cms.assess)! < row.assess_frequency_days ? <span style={{ color: "var(--warn)" }}> (this system assesses it every {row.assess_frequency_days} days)</span> : null}. </>}
                {cms.inHva && <><b>HVA overlay:</b> selected. </>}{cms.supplemental && <><b>Supplemental</b> (optional). </>}
              </p>
              <p className="small" style={{ marginBottom: 4 }}><b>CMS statement</b> <span className="mut">(🄻 Low, 🄼 Moderate, 🄷 High, 🅅 HVA mark CMS&apos;s value for each)</span></p>
              <div className="small mono" style={{ whiteSpace: "pre-wrap" }}>{cms.statement}</div>
              {cms.parts.map((p) => (
                <div key={p.part} className="small" style={{ marginTop: 6 }}>
                  {p.levels && <div className="mut">Part {p.part}: {p.levels.map((w) => w[0].toUpperCase() + w.slice(1)).join(", ")} in the ARS.</div>}
                  {p.text && <div className="mono" style={{ whiteSpace: "pre-wrap" }}>{p.text}</div>}
                </div>
              ))}
              {cms.hva && <details style={{ marginTop: 8 }}><summary className="small">HVA overlay wording</summary><div className="small mono" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{cms.hva}</div></details>}
              <p className="small mut" style={{ marginTop: 8 }}>From CMS&apos;s Acceptable Risk Safeguards {cms.version}, as CMS gives them; check with your CMS ISSO for the version in force. Enter the values that apply in the parameters above.</p>
            </div>
          )}

          {fr && (
            <div className="card">
              <h2>FedRAMP {fr.level} (legacy)</h2>
              {!fr.inBaseline && <div className="note small">Not in the FedRAMP {fr.level} baseline; added to this system some other way.</div>}
              {fr.tailoring && <p className="small"><b>LI-SaaS tailoring:</b> {fr.tailoring}{fr.tailoringMeaning && <span className="mut"> — {fr.tailoringMeaning}</span>}</p>}
              {fr.comment && <p className="small" style={{ whiteSpace: "pre-wrap" }}><b>Tailoring comment:</b> {fr.comment}</p>}
              {fr.params && <><p className="small" style={{ marginBottom: 4 }}><b>FedRAMP-defined values</b></p><div className="small mono" style={{ whiteSpace: "pre-wrap" }}>{fr.params}</div></>}
              {fr.conmon && <p className="small" style={{ whiteSpace: "pre-wrap" }}><b>Continuous monitoring:</b> {fr.conmon}</p>}
              {fr.requirements && <details style={{ marginTop: 8 }}><summary className="small">Additional FedRAMP requirements and guidance</summary><p className="small" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{fr.requirements}</p></details>}
              {!fr.params && !fr.conmon && !fr.requirements && !fr.tailoring && <p className="small mut">FedRAMP's workbook sets no values or extra requirements for this control.</p>}
              <p className="small mut" style={{ marginTop: 8 }}>From FedRAMP's legacy baseline workbook, which the FedRAMP Consolidated Rules for 2026 replace. Values are numbered by statement part, as in the FedRAMP SSP; enter them in the parameters above where they apply.</p>
            </div>
          )}

          {frShow && (
            <div className="card">
              <h2>FedRAMP 2026 (Consolidated Rules){frProf ? ` · ${frProf.type} Class ${frProf.cls}` : ""}</h2>
              {fr26Ctl && (fr26Ctl.parameters.length > 0 || fr26Ctl.guidance.length > 0 || fr26Ctls.length > 0) ? <>
                {fr26Ctl.parameters.length > 0 && <><p className="small" style={{ marginBottom: 4 }}><b>FedRAMP parameter values</b></p><ul className="small mono" style={{ paddingLeft: 18, margin: "0 0 8px" }}>{fr26Ctl.parameters.map((p) => <li key={p.parameterId}>{p.parameterId}: {p.value} <span className="mut" style={{ fontFamily: "inherit" }}>{frHere(p.parameterId, p.value)}</span></li>)}</ul></>}
                {fr26Ctl.guidance.map((g, i) => <p key={i} className="small">{g}</p>)}
                {fr26Ctls.map((v) => <div key={v.cls}>
                  <p className="small" style={{ marginBottom: 4 }}><b>Class {v.cls}</b></p>
                  {v.parameters.length > 0 && <ul className="small mono" style={{ paddingLeft: 18, margin: "0 0 4px" }}>{v.parameters.map((p) => <li key={p.parameterId}>{p.parameterId}: {p.value} <span className="mut" style={{ fontFamily: "inherit" }}>{frHere(p.parameterId, p.value)}</span></li>)}</ul>}
                  {v.guidance.map((g, i) => <p key={i} className="small">{g}</p>)}
                </div>)}
                {frProf && fr26Ctl.byClass.length > 0 && !fr26Ctls.length && <p className="small mut">The release gives class-specific guidance for this control, but none for Class {frProf.cls}.</p>}
              </> : <p className="small mut">No FedRAMP 2026 guidance or parameter values for this control.</p>}
              {fr26Ksi.length > 0 && <p className="small"><b>Key Security Indicators mapping this control:</b> {fr26Ksi.map((k) => `${k.id} ${k.name}`).join("; ")}</p>}
              {fr26Rules.length > 0 && <p className="small"><b>Rules naming this control:</b> {fr26Rules.map((r) => `${r.id} (${r.force})`).join(", ")}</p>}
              {!frProf && <p className="small mut">Record the FedRAMP certification type, path and class in the registration profile to see class-specific guidance and the rules that apply.</p>}
              <p className="small mut" style={{ marginTop: 8 }}>From the FedRAMP Consolidated Rules for 2026 as published; see the <Link href={`/systems/${sys.id}/fedramp`}>FedRAMP 2026</Link> page for all applicable rules.</p>
            </div>
          )}

          {nssSys && (
            <div className="card">
              <h2>CNSSI 1253 (Appendix D)</h2>
              {cn ? <>
                <table className="small" style={{ width: "auto" }}>
                  <thead><tr><th scope="col">Objective</th><th scope="col">Low</th><th scope="col">Moderate</th><th scope="col">High</th></tr></thead>
                  <tbody>{([["c", "Confidentiality"], ["i", "Integrity"], ["a", "Availability"]] as const).map(([k, name]) => (
                    <tr key={k}><th scope="row">{name}{cia[k] ? <span className="mut"> (system: {cia[k]})</span> : null}</th>{[0, 1, 2].map((n) => {
                      const m = cn[k][n], here = cia[k] === (["Low", "Moderate", "High"] as const)[n];
                      return <td key={n} className="mono" style={here ? { fontWeight: 700, outline: "1px solid currentColor" } : undefined}>{m === "-" ? "" : m}</td>;
                    })}</tr>))}</tbody>
                </table>
                {why.length ? <p className="small">Selected at this system&apos;s levels by {why.map((w) => `${w.obj} (${w.level}${w.mark === "+" ? ", added for NSS" : ""})`).join("; ")}.</p>
                  : cia.c && cia.i && cia.a ? <p className="small">Not selected by CNSSI 1253 at this system&apos;s C/I/A levels.</p>
                  : <p className="small mut">Categorize the system to see whether CNSSI 1253 selects this control at its levels.</p>}
              </> : <p className="small mut">Not in any CNSSI 1253 baseline.</p>}
              <p className="small mut" style={{ marginTop: 8 }}>X: in the SP 800-53B baseline for NSS; +: added for NSS. The system&apos;s level is outlined. From CNSSI 1253 Appendix D (2022); its parameter values and justifications aren&apos;t bundled.</p>
            </div>
          )}

          {attackFor.length > 0 && (
            <div className="card">
              <h2>MITRE ATT&amp;CK</h2>
              <p className="small">Helps mitigate <b>{attackFor.length}</b> ATT&amp;CK technique{attackFor.length === 1 ? "" : "s"} and sub-techniques, according to the Center for Threat-Informed Defense&apos;s mappings{c.rev === "rev4" ? " (published against Rev. 5, matched by control number)" : ""}.</p>
              <Link className="small" href={`/threats/attack?control=${mappingId(cid)}`}>See the techniques →</Link>{" · "}<Link className="small" href={`/systems/${sys.id}/threats`}>System threat coverage →</Link>
            </div>
          )}

          {(zt.info || zt.nss) && (
            <div className="card">
              <h2>Zero Trust &amp; NSS</h2>
              {c.rev === "rev4" && <div className="note small">Mappings are published against Rev. 5. Matched by control number; the Rev. 4 control text may differ.</div>}
              {zt.info ? <>
                <p className="small"><b>Pillars:</b> {zt.info.pillars.join(", ")}</p>
                <p className="small"><b>Supports {zt.acts.length} activities:</b></p>
                <ul className="small" style={{ paddingLeft: 18, margin: "0 0 8px" }}>{zt.acts.map((a) => <li key={a.id}><span className="mono">{a.id}</span> {a.name} <Chip v={a.level} tone={a.level === "Target" ? "info" : ""} /> <span className="mut">ZIG {a.phase === "D" ? "Discovery" : "Phase " + a.phase}</span></li>)}</ul>
                {zt.info.clsOv && <p className="small"><b>Classified Overlay:</b> {zt.info.clsOv}</p>}
                {zt.info.csfc > 0 && <p className="small"><b>CSfC:</b> {zt.info.csfc} requirement(s) map here</p>}
              </> : <p className="small mut">Not allocated by the DoD ZT Overlays.</p>}
              {zt.nss && <p className="small"><b>CNSSI 1253:</b> baseline from {({ L: "Low", M: "Moderate", H: "High" } as Record<string, string>)[zt.nss[0]]}{zt.nss[1] ? " (NSS + addition)" : ""} · p. {zt.nss[2]}</p>}
              <Link className="small" href={`/systems/${sys.id}/zero-trust`}>System ZT readiness →</Link>
            </div>
          )}

          {rapMap && (
            <div className="card">
              <h2>A.U.D.I.T. personnel evidence</h2>
              <p className="small mut">{rapMap.rationale}</p>
              {rap && rap.applicable ? <>
                <p><b>{rap.compliant}/{rap.applicable}</b> applicable active users current ({rap.pct}%)</p>
                {rap.gaps.slice(0, 8).map((g) => <div key={g.user.id} className="small">{g.user.last}, {g.user.first}: {rapMap.kinds.filter((k) => g.required.includes(k)).map((k) => `${k} ${g.status[k].status}`).join(", ")}</div>)}
                {rap.gaps.length > 8 && <div className="small mut">…and {rap.gaps.length - 8} more</div>}
              </> : <p className="small mut">No A.U.D.I.T. snapshot imported.</p>}
              <Link className="small" href={`/systems/${sys.id}/audit-status`}>A.U.D.I.T. snapshots →</Link>
            </div>
          )}

          {stig.length > 0 && (
            <div className="card">
              <h2>STIG results</h2>
              <p className="small">{stig.length} rule result(s) mapped through CCIs: <b>{stigOpen.length}</b> open, {stig.filter((f) => f.status === "NotAFinding").length} not a finding, {stig.filter((f) => f.status === "Not_Reviewed").length} not reviewed.</p>
              {stigOpen.slice(0, 8).map((f) => <div key={f.id} className="small"><Chip v={catOf(effSeverity(f))} tone={effSeverity(f) === "high" ? "bad" : effSeverity(f) === "medium" ? "warn" : "info"} /> <span className="mono">{f.vuln_id}</span> {f.rule_title.slice(0, 70)} <span className="mut">({f.host_name})</span></div>)}
              {stigOpen.length > 8 && <div className="small mut">…and {stigOpen.length - 8} more</div>}
              <Link className="small" href={`/systems/${sys.id}/stigs`}>All STIG findings →</Link>
            </div>
          )}

          {scanRes && scanSum && (
            <div className="card">
              <h2>ACAS / Nessus scans</h2>
              <p className="small">Current scan picture suggests: <Chip v={scanRes.result} /></p>
              <p className="small">{scanRes.evidence}</p>
              {scanRes.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{scanRes.finding.slice(0, 800)}</p>}
              <p className="small mut">{scanSum.cat1} CAT I · {scanSum.cat2} CAT II · {scanSum.cat3} CAT III open instances; {scanSum.overdue} vulnerabilities past due.</p>
              <Link className="small" href={`/systems/${sys.id}/scans`}>Scan results →</Link>
            </div>
          )}

          {icPic && (
            <div className="card">
              <h2>Interconnections</h2>
              {icPic.result ? <><p className="small">The interconnection register suggests: <Chip v={icPic.result.result} /></p><p className="small">{icPic.result.evidence}</p>{icPic.result.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{icPic.result.finding.slice(0, 800)}</p>}</> : <p className="small mut">No active interconnections recorded.</p>}
              <Link className="small" href={`/systems/${sys.id}/interconnections`}>Interconnections →</Link>
            </div>
          )}

          {pol && (
            <div className="card">
              <h2>Organization policy and procedures</h2>
              <p className="small">The policy library suggests: <Chip v={pol.state === "Covered" ? "Satisfied" : "Other Than Satisfied"} /> <span className="mut">({pol.state})</span></p>
              <p className="small">{pol.detail}</p>
              {pol.docs.map((d) => { const st = policyState(d); return <div key={d.id} className="small"><Link href={`/organization/policies?d=${d.id}#doc`}>{d.title}</Link> <span className="mut">{d.kind}{d.version && `, v${d.version}`}</span> <Chip v={st.state} tone={st.state === "Current" ? "ok" : st.state === "Review overdue" ? "bad" : "warn"} />{st.next && <span className="mut"> next review {st.next}</span>}</div>; })}
              <Link className="small" href="/organization/policies">Policy library →</Link>
            </div>
          )}

          {cadence && (
            <div className="card">
              <h2>Recurring activity</h2>
              <p className="small">{cadence.review.title}, every {cadence.review.months} month(s): <Chip v={cadence.result} /></p>
              <p className="small">{cadence.evidence}</p>
              {cadence.finding && <p className="small" style={{ color: "var(--bad)" }}>{cadence.finding}</p>}
              <Link className="small" href={`/systems/${sys.id}/reviews`}>Reviews →</Link>
            </div>
          )}

          {privRes !== undefined && (
            <div className="card">
              <h2>Privacy (PTA/PIA)</h2>
              {privRes ? <><p className="small">The PTA/PIA record suggests: <Chip v={privRes.result} /></p><p className="small">{privRes.evidence.slice(0, 600)}</p>{privRes.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{privRes.finding.slice(0, 800)}</p>}</> : <p className="small mut">The privacy threshold analysis is not answered yet.</p>}
              <Link className="small" href={`/systems/${sys.id}/privacy`}>Privacy →</Link>
            </div>
          )}

          {invRes !== undefined && (
            <div className="card">
              <h2>Inventory</h2>
              {invRes ? <><p className="small">Inventory and current scans suggest: <Chip v={invRes.result} /></p><p className="small">{invRes.evidence}</p>{invRes.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{invRes.finding.slice(0, 800)}</p>}</> : <p className="small mut">No components and no scans.</p>}
              <Link className="small" href={`/systems/${sys.id}/inventory`}>Inventory →</Link>
            </div>
          )}

          {ia && (
            <div className="card">
              <h2>IA products and NIAP evaluation</h2>
              {ia.result ? <><p className="small">The IA product list suggests for SA-4(7): <Chip v={ia.result.result} /></p><p className="small">{ia.result.evidence}</p></>
                : <p className="small">No IA or IA-enabled products are listed{ia.required ? "; this is required for this system (CNSSP 11, DoDI 8500.01)" : ""}.</p>}
              <Link className="small" href={`/systems/${sys.id}/inventory/niap`}>IA products →</Link>
            </div>
          )}

          {dirs && (
            <div className="card">
              <h2>Security directives</h2>
              {dirs.length ? <>
                <p className="small">{dirs.filter((x) => x.k.state === "Done").length} of {dirs.length} directive(s) carried out, mitigated or not applicable{dirs.some((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged") ? `; ${dirs.filter((x) => x.k.state === "Overdue" || x.k.state === "Not acknowledged").length} overdue or not acknowledged` : ""}{dirs.some((x) => x.k.state === "Not met") ? `; ${dirs.filter((x) => x.k.state === "Not met").length} reported not met` : ""}.</p>
                <ul className="small" style={{ margin: "0 0 8px", paddingLeft: 18 }}>{dirs.slice(0, 8).map((x) => <li key={x.d.id}><Link href={`/directives/${x.d.id}#s${sys.id}`}>{x.d.number}</Link> {x.d.title}: {x.r.status}{x.k.due && x.k.state !== "Done" ? ` (${x.k.state.toLowerCase()}, ${x.k.due})` : ""}</li>)}</ul>
              </> : <p className="small">No security directives recorded for this system.</p>}
              <Link className="small" href="/directives">Security directives →</Link>
            </div>
          )}

          {san && (
            <div className="card">
              <h2>Media sanitization log</h2>
              {san.total ? <p className="small">{san.lastYear} record(s) in the last year ({san.byMethod.Clear} clear, {san.byMethod.Purge} purge, {san.byMethod.Destroy} destroy); last {san.last}. {san.unverified ? `${san.unverified} not verified. ` : ""}{san.attention ? `${san.attention} need attention.` : ""}</p> : <p className="small mut">Nothing recorded yet.</p>}
              <Link className="small" href={`/systems/${sys.id}/inventory/sanitization`}>Media sanitization log →</Link>
            </div>
          )}

          {psCounts && (
            <div className="card">
              <h2>Personnel security</h2>
              <p className="small">{personnelControlLine(bareId(cid), psCounts)}</p>
              <Link className="small" href={`/systems/${sys.id}/prepare#personnel`}>Role holders&apos; status →</Link>
            </div>
          )}

          {certSum && (
            <div className="card">
              <h2>PKI certificates</h2>
              <p className={`small${certSum.inUse ? "" : " mut"}`}>{certControlLine(certSum)}</p>
              <Link className="small" href={`/systems/${sys.id}/crypto/certificates`}>PKI certificates →</Link>
            </div>
          )}

          {facPic && (
            <div className="card">
              <h2>Facilities</h2>
              <p className="small">{facilityControlLine(facPic.classification, facPic.rows, facPic.problems)}</p>
              <Link className="small" href={`/systems/${sys.id}/inventory/facilities`}>Facilities →</Link>
            </div>
          )}

          {maint && (
            <div className="card">
              <h2>Maintenance log</h2>
              <p className={`small${maint.total ? "" : " mut"}`}>{maintenanceControlLine(bareId(cid), maint)}</p>
              <Link className="small" href={`/systems/${sys.id}/inventory/maintenance`}>Maintenance log →</Link>
            </div>
          )}

          {cryptoPic && (
            <div className="card">
              <h2>Cryptographic inventory</h2>
              {!cryptoUses.length
                ? (cryptoPic.result ? <><p className="small">The inventory suggests: <Chip v={cryptoPic.result.result} /></p>{cryptoScan > 0 && <p className="small">Current scans report {cryptoScan} cryptography finding(s): <Link href={`/systems/${sys.id}/crypto#evidence`}>compare them with the inventory</Link>.</p>}<p className="small">{cryptoPic.result.evidence}</p>{cryptoPic.result.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{cryptoPic.result.finding.slice(0, 800)}</p>}</> : <p className="small mut">No cryptographic use is in service.</p>)
                : cryptoRows.length ? cryptoRows.slice(0, 12).map((c) => <div key={c.id} className="small" style={{ marginBottom: 4 }}><b>{c.name}</b>: {c.algorithms || "algorithms not recorded"} <Chip v={c.validation || "Unknown"} />{c.cmvp_cert && <span className="mono"> CMVP {c.cmvp_cert}</span>}</div>)
                : <p className="small mut">No {cryptoUses.join(" or ").toLowerCase()} cryptography in service is recorded.</p>}
              <Link className="small" href={`/systems/${sys.id}/crypto`}>Cryptographic inventory →</Link>
            </div>
          )}

          {ppsSum && (
            <div className="card">
              <h2>PPSM registry</h2>
              {ppsRes ? <><p className="small">Registry and current scans suggest: <Chip v={ppsRes.result} /></p><p className="small">{ppsRes.evidence}</p>{ppsRes.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{ppsRes.finding.slice(0, 800)}</p>}</> : <p className="small mut">No ports, protocols or services registered and no scans.</p>}
              <Link className="small" href={`/systems/${sys.id}/ppsm`}>PPSM registry →</Link>
            </div>
          )}

          <div className="card">
            <h2>Assessment history</h2>
            {results.length ? results.map((r, i) => <div key={i} className="small" style={{ marginBottom: 6 }}><Chip v={r.result} /> <Link href={`/systems/${sys.id}/assess/${r.assessment_id}`}>{r.name}</Link>{r.objective_id && <span className="mono"> {r.objective_id}</span>} <span className="mut">{fmtDate(r.assessed_at)}</span>{r.finding && <div className="mut">{r.finding.slice(0, 160)}</div>}</div>) : <p className="small mut">Not assessed.</p>}
          </div>

          <div className="card">
            <h2>POA&amp;M</h2>
            {poams.map((p) => <div key={p.id} className="small"><Link href={`/systems/${sys.id}/poam/${p.id}`}>#{p.id} {p.weakness.slice(0, 80)}</Link> <Chip v={p.status} /> <Chip v={p.severity} /></div>)}
            {!poams.length && <p className="small mut">None.</p>}
            {edit && <Link className="small" href={`/systems/${sys.id}/poam?new=1&control=${cid}`}>+ New POA&amp;M item</Link>}
          </div>

          <div className="card">
            <h2>Evidence</h2>
            {arts.map((a) => <div key={a.id} className="small"><a href={`/api/artifacts/${a.id}`}>{a.title}</a> <span className="mut">{fmtDate(a.uploaded_at)}</span></div>)}
            {reqs.length > 0 && <div className="small" style={{ marginTop: 8 }}><b>Evidence requests</b>{reqs.map((r) => <div key={r.id}><Link href={`/systems/${sys.id}/evidence?r=${r.id}#request`}>#{r.id} {r.title}</Link> <Chip v={r.status} /></div>)}</div>}
            {can(["SCA", "ISSM"]) && <p className="small"><Link href={`/systems/${sys.id}/evidence`}>Request evidence for this control</Link></p>}
            {edit && (
              <form action={uploadArtifact} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="control_id" value={cid} /><Hidden name="category" value="Evidence" />
                <input type="file" name="file" aria-label="Control evidence files" multiple required style={{ marginBottom: 6 }} />
                <button className="sm">Upload evidence</button>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
