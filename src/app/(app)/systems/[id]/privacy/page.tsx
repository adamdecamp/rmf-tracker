import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { withRev } from "@/lib/rev";
import { EDITOR_ROLES } from "@/lib/rmf";
import { privacyPicture, suggestImpact, controlName, addYears, PIA_REVIEW_YEARS, SUBJECTS, PII_CATEGORIES, SENSITIVE, RECORD_COUNTS, SOURCES, METHODS, SHARING, PAS, IMPACTS, SSN, type Privacy } from "@/lib/privacy";
import { savePrivacy, privacyWorkflow, privacyToAssessment } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Privacy" };

const STATE_TONE: Record<string, string> = { Met: "ok", Open: "bad", "Not applicable": "" };
const STATUS_TONE: Record<string, string> = { Draft: "warn", Submitted: "warn", Approved: "ok" };
const REVIEW_TONE: Record<string, string> = { Overdue: "bad", "Due soon": "warn", Current: "ok" };

function YesNo({ name, v, label, hint }: { name: string; v: string; label: string; hint?: string }) {
  return <Field label={label} hint={hint}><KeyedSelect name={name} defaultValue={v}><option value="">Not answered</option><option>Yes</option><option>No</option></KeyedSelect></Field>;
}
function Checks({ name, options, v, mark }: { name: string; options: readonly string[]; v: string[]; mark?: Set<string> }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "2px 12px", marginBottom: 10 }}>
      {options.map((o) => <label key={o} className="chk small" style={{ margin: 0 }}><input type="checkbox" name={name} value={o} defaultChecked={v.includes(o)} /> {o}{mark?.has(o) && <span className="mut" title="Sensitive data field (SP 800-122)"> *</span>}</label>)}
    </div>
  );
}
const Area = ({ name, label, v, hint, rows = 3, max = 4000 }: { name: keyof Privacy; label: string; v: string; hint?: string; rows?: number; max?: number }) => (
  <Field label={label} hint={hint}><textarea name={name} rows={rows} defaultValue={v} maxLength={max} /></Field>
);

export default async function PrivacyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  // Link a requirement's control only when the system has it (Rev 4 systems, or a baseline without it, would 404).
  const onSystem = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ?", sys.id).map((r) => r.control_id));
  const back = `/systems/${sys.id}/privacy`;
  const { rec, p, obs, det, results, summary, ctx, conflicts } = privacyPicture(sys.id);
  const edit = can([...EDITOR_ROLES, "PO"]);
  const po = can(["PO"]);
  const sug = suggestImpact(p);
  const pia = p.collects_pii === "Yes";
  const open = obs.filter((o) => o.state === "Open");
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Determination" v={<span style={{ color: det.required === null ? "var(--warn)" : undefined }}>{det.headline}</span>} h={p.collects_pii === "Yes" ? `${p.subjects.length} subject group(s), ${p.categories.length} PII categories` : "Privacy threshold analysis"} />
        <Kpi l="Status" v={<Chip v={rec ? p.status : "Not started"} tone={rec ? STATUS_TONE[p.status] : "warn"} />} h={p.approved_at ? `${p.status === "Approved" ? "Approved" : "Last approved"} ${p.approved_at} by ${p.approver_name}` : rec?.submitted_at ? `Submitted ${rec.submitted_at.slice(0, 10)}` : "Needs privacy officer approval"} />
        <Kpi l="Open obligations" v={<span style={{ color: open.length ? "var(--bad)" : undefined }}>{open.length}</span>} h={`of ${obs.filter((o) => o.state !== "Not applicable").length} that apply`} />
        <Kpi l="Next review" v={p.status === "Approved" ? p.next_review ?? "—" : "—"} h={summary.review === "Not approved" ? `Set at approval (${PIA_REVIEW_YEARS} years by default)` : <Chip v={summary.review} tone={REVIEW_TONE[summary.review]} />} />
      </div>
      {p.review_note && <div className="note"><b>{p.status === "Draft" ? "Returned by the privacy officer:" : "Approval note:"}</b> {p.review_note}</div>}

      <div className="grid g2">
        <div className="card">
          <h2>{det.headline}</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>{det.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          {conflicts.length > 0 && <ul className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>{conflicts.map((c, i) => <li key={i}><Chip v="Check" tone="warn" /> {c}</li>)}</ul>}
          <div className="actions">
            {rec && p.status === "Draft" && edit && <form action={privacyWorkflow}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="submit" /><button className="pri">Submit for privacy officer review</button></form>}
            <Link className="btn" href={`/systems/${sys.id}/reports/pia`}>Printable PTA/PIA</Link>
            {results.length > 0 && can(["SCA", "ISSM", "PO"]) && ctx.rev === "rev5" && <form action={privacyToAssessment}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Record as an RA-8 / PT assessment</button></form>}
            {pia && ctx.rev === "rev5" && !ctx.privacyBaseline && <Link className="btn" href={`/systems/${sys.id}/select`}>Apply privacy baseline</Link>}
          </div>
          {p.status === "Submitted" && po && (
            <div className="grid g2" style={{ marginTop: 12 }}>
              <form action={privacyWorkflow}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="approve" />
                <Field label="Next review" hint={`Blank: ${addYears(ctx.today, PIA_REVIEW_YEARS)} (${PIA_REVIEW_YEARS} years, DoDI 5400.16)`}><input type="date" name="next_review" /></Field>
                <Field label="Approval note"><input name="note" maxLength={2000} /></Field>
                <button className="pri">Approve</button>
              </form>
              <form action={privacyWorkflow}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="return" />
                <Field label="What needs to change"><textarea name="note" rows={3} required maxLength={2000} /></Field>
                <button>Return to Draft</button>
              </form>
            </div>
          )}
          {p.status === "Submitted" && !po && <p className="small mut">Waiting for a Privacy Officer on this system to approve or return it.</p>}
        </div>

        <div className="card tight">
          <h2 style={{ padding: "14px 16px 0" }}>Obligations</h2>
          <div className="tw"><table>
            <thead><tr><th scope="col">Requirement</th><th scope="col">Control</th><th scope="col">State</th></tr></thead>
            <tbody>{obs.map((o) => (
              <tr key={o.key}>
                <td className="small"><b>{o.label}</b><div className="mut">{o.basis}</div>{o.detail && <div>{o.detail}</div>}</td>
                <td className="small nowrap">{o.control ? onSystem.has(withRev(sys.control_rev, o.control)) ? <Link href={`/systems/${sys.id}/controls/${withRev(sys.control_rev, o.control)}`}>{o.control.toUpperCase()}</Link> : <span className="mut" title="Not on this system">{o.control.toUpperCase()}</span> : ""}</td>
                <td><Chip v={o.state} tone={STATE_TONE[o.state]} /></td>
              </tr>
            ))}</tbody>
          </table></div>
          {results.length > 0 && ctx.rev === "rev5" && <p className="small mut" style={{ padding: "0 16px 12px" }}>Suggested results: {results.map((r) => `${controlName(r.control).split(" ")[0]} ${r.result}`).join(" · ")}</p>}
        </div>
      </div>

      <form action={savePrivacy}>
        <Back to={back} /><Hidden name="system_id" value={sys.id} />
        {pia && <Hidden name="_pia" value="1" />}
        <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="card">
            <h2>Privacy threshold analysis</h2>
            <p className="small mut">Answer these first. They decide whether a full PIA is needed and which Privacy Act, Paperwork Reduction Act and DoD requirements apply. Saving sets the system&apos;s &quot;processes PII&quot; flag.{p.status !== "Draft" && " Saving an approved or submitted record returns it to Draft."}</p>
            <div className="grid g3" style={{ gap: 10 }}>
              <YesNo name="collects_pii" v={p.collects_pii} label="Does the system collect, maintain, use or share PII?" hint="Includes PII of employees and contractors, not only the public" />
              <Field label="How many individuals"><KeyedSelect name="record_count" defaultValue={p.record_count}>{RECORD_COUNTS.map((r) => <option key={r} value={r}>{r || "Not answered"}</option>)}</KeyedSelect></Field>
              <YesNo name="retrieved_by_id" v={p.retrieved_by_id} label="Retrieved by name or other personal identifier?" hint="Yes makes it a Privacy Act system of records (SORN)" />
              <YesNo name="public_collection" v={p.public_collection} label="Same questions asked of 10+ members of the public?" hint="Paperwork Reduction Act: OMB control number" />
              <YesNo name="phi" v={p.phi} label="Protected health information (HIPAA)?" />
              <Field label="Privacy Act Statement or notice given?"><KeyedSelect name="pas" defaultValue={p.pas}>{PAS.map((x) => <option key={x} value={x}>{x || "Not answered"}</option>)}</KeyedSelect></Field>
            </div>
            <h3>Whose PII</h3>
            <Checks name="subjects" options={SUBJECTS} v={p.subjects} />
            <h3>PII categories <span className="small mut" style={{ fontWeight: 400 }}>* sensitive data field</span></h3>
            <Checks name="categories" options={PII_CATEGORIES} v={p.categories} mark={SENSITIVE} />
            <div className="grid g2" style={{ gap: 10 }}>
              <Field label="Other PII"><input name="other_pii" defaultValue={p.other_pii} maxLength={1000} /></Field>
              <Field label="Records retention schedule" hint="NARA GRS item or approved component schedule"><input name="retention" defaultValue={p.retention} maxLength={1000} placeholder="GRS 2.2 item 010" /></Field>
              <Field label="SORN identifier" hint="As published in the Federal Register"><input name="sorn_id" defaultValue={p.sorn_id} maxLength={200} placeholder="DPR 39 DoD" /></Field>
              <Field label="SORN citation or link"><input name="sorn_citation" defaultValue={p.sorn_citation} maxLength={500} placeholder="88 FR 12345" /></Field>
              <Field label="OMB control number"><input name="omb_control" defaultValue={p.omb_control} maxLength={50} placeholder="0704-0000" /></Field>
              <Field label="OMB control number expires"><input type="date" name="omb_expiration" defaultValue={p.omb_expiration ?? ""} /></Field>
            </div>
            {(p.categories.includes(SSN) || p.ssn_justification) && <Area name="ssn_justification" label="Justification for collecting the SSN" hint="Acceptable use under DoDI 1000.30 Enclosure 2, and why the DoD ID number cannot be used" v={p.ssn_justification} rows={2} />}
            <div className="grid g2" style={{ gap: 10 }}>
              <Field label="PII confidentiality impact level (SP 800-122)" hint={sug ? `Suggested: ${sug.level}. ${sug.why}` : "Low, Moderate or High"}><KeyedSelect name="pii_impact" defaultValue={p.pii_impact}>{IMPACTS.map((x) => <option key={x} value={x}>{x || "Not set"}</option>)}</KeyedSelect></Field>
              <Area name="impact_rationale" label="Impact level rationale" hint="Identifiability, quantity, sensitivity, context of use, obligations, access and location" v={p.impact_rationale} rows={2} />
            </div>
          </div>

          {pia ? (
            <div className="card">
              <h2>Privacy impact assessment</h2>
              <div className="grid g2" style={{ gap: 10 }}>
                <Area name="authority" label="Legal authority (PT-2)" hint="Statute, executive order or regulation that authorizes collection" v={p.authority} rows={2} />
                <Area name="purpose" label="Purpose of collection (PT-3)" v={p.purpose} rows={2} />
                <Area name="uses" label="Intended uses" hint="Mission or administrative uses, and any matching or analytics" v={p.uses} />
                <Area name="consent" label="Opportunity to object or consent" hint="How individuals can decline, consent to specific uses, or are told they cannot" v={p.consent} />
              </div>
              <h3>Sources of the PII</h3>
              <Checks name="sources" options={SOURCES} v={p.sources} />
              <h3>Collection methods</h3>
              <Checks name="methods" options={METHODS} v={p.methods} />
              <h3>Shared with</h3>
              <Checks name="sharing" options={SHARING} v={p.sharing} />
              <div className="grid g2" style={{ gap: 10 }}>
                <Area name="sharing_detail" label="Sharing details" hint="Who, what, why and under which routine use or agreement" v={p.sharing_detail} />
                <YesNo name="contractor_clauses" v={p.contractor_clauses} label="Contracts include FAR 52.224-1/-2/-3?" hint="When contractors handle the PII" />
                <Area name="minimization" label="PII minimization" hint="Elements removed or masked; limits on collection (SI-12(1), PM-5(1))" v={p.minimization} />
                <Area name="safeguards" label="Safeguards" hint="Administrative, technical and physical; encryption, access control, auditing" v={p.safeguards} max={8000} />
              </div>
              <Area name="risks" label="Privacy risks and mitigations" v={p.risks} rows={4} max={8000} />
              <Field label="Published PIA link" hint="Where the approved PIA is posted for the public, if it is"><input name="published_url" defaultValue={p.published_url} maxLength={500} placeholder="https://" /></Field>
            </div>
          ) : <div className="note">{p.collects_pii === "No" ? "No PII: the PIA sections are not needed." : "Answer Yes to the first question and save to open the PIA sections."}</div>}
          {edit && <div className="actions" style={{ marginBottom: 16 }}><button className="pri">Save PTA{pia ? "/PIA" : ""}</button></div>}
        </fieldset>
      </form>
      {rec?.updated_at && <p className="small mut">Last saved {rec.updated_at} by {rec.updated_by_name ?? "unknown"}.</p>}
    </>
  );
}
