import { loadSystem } from "@/lib/page";
import { all, getSetting } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { PrintButton } from "@/components/PrintButton";
import { privacyPicture } from "@/lib/privacy";

export const metadata = { title: "Privacy impact assessment" };

const yn = (v: string) => v || "Not answered";
const list = (a: string[], extra = "") => [...a, ...(extra ? [extra] : [])].join("; ") || "None recorded";

export default async function PiaReport({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const { p, rec, det, obs } = privacyPicture(sys.id);
  const people = all<{ role: string; display_name: string; email: string | null }>("SELECT r.role, u.display_name, u.email FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 AND r.role IN ('SO','ISSM','ISSO','PO') ORDER BY r.role", sys.id);
  const pta: [string, string][] = [
    ["Handles PII", yn(p.collects_pii)],
    ["Individuals", list(p.subjects)],
    ["PII categories", list(p.categories, p.other_pii)],
    ["Number of individuals", p.record_count || "Not answered"],
    ["Retrieved by personal identifier (system of records)", yn(p.retrieved_by_id)],
    ["System of records notice", p.sorn_id ? `${p.sorn_id}${p.sorn_citation ? ` (${p.sorn_citation})` : ""}` : "None recorded"],
    ["Collection from 10+ members of the public", yn(p.public_collection)],
    ["OMB control number", p.omb_control ? `${p.omb_control}${p.omb_expiration ? `, expires ${p.omb_expiration}` : ""}` : "None recorded"],
    ["Protected health information", yn(p.phi)],
    ["Privacy Act Statement / notice", p.pas || "Not answered"],
    ["Records retention schedule", p.retention || "Not recorded"],
    ["PII confidentiality impact level", p.pii_impact ? `${p.pii_impact}${p.impact_rationale ? `. ${p.impact_rationale}` : ""}` : "Not set"],
  ];
  if (p.ssn_justification) pta.splice(3, 0, ["SSN justification", p.ssn_justification]);
  const pia: [string, string][] = [
    ["Legal authority", p.authority], ["Purpose", p.purpose], ["Intended uses", p.uses],
    ["Sources", list(p.sources)], ["Collection methods", list(p.methods)], ["Shared with", list(p.sharing)], ["Sharing details", p.sharing_detail],
    ["FAR Privacy Act clauses in contracts", p.sharing.includes("Contractors") ? yn(p.contractor_clauses) : "No contractor sharing"],
    ["Opportunity to object or consent", p.consent], ["PII minimization", p.minimization], ["Safeguards", p.safeguards], ["Privacy risks and mitigations", p.risks],
    ["Published at", p.published_url],
  ];
  const Rows = ({ rows }: { rows: [string, string][] }) => <div className="tx"><table className="small"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row" style={{ width: 280, verticalAlign: "top" }}>{k}</th><td style={{ whiteSpace: "pre-wrap" }}>{v || "Not documented."}</td></tr>)}</tbody></table></div>;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">Privacy Threshold Analysis{p.collects_pii === "Yes" ? " and Privacy Impact Assessment" : ""}</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · {getSetting("org_name")} · generated {new Date().toISOString().slice(0, 10)}</p>
      <p className="small">Status: <b>{rec ? p.status : "Not started"}</b>{p.approved_at && <> · approved {p.approved_at} by {p.approver_name}</>}{p.next_review && <> · next review {p.next_review}</>}</p>
      <h2>1. Determination</h2>
      <p><b>{det.headline}.</b></p>
      <ul className="small">{det.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      <h2>2. Privacy threshold analysis</h2>
      <Rows rows={pta} />
      {p.collects_pii === "Yes" && <><h2>3. Privacy impact assessment</h2><Rows rows={pia} /></>}
      <h2>{p.collects_pii === "Yes" ? 4 : 3}. Requirements</h2>
      <div className="tx"><table className="small"><thead><tr><th scope="col">Requirement</th><th scope="col">Basis</th><th scope="col">Control</th><th scope="col">State</th><th scope="col">Detail</th></tr></thead>
        <tbody>{obs.map((o) => <tr key={o.key}><td>{o.label}</td><td>{o.basis}</td><td>{o.control?.toUpperCase() ?? ""}</td><td>{o.state}</td><td>{o.detail}</td></tr>)}</tbody></table></div>
      <h2>{p.collects_pii === "Yes" ? 5 : 4}. Points of contact</h2>
      {people.length ? <div className="tx"><table className="small"><tbody>{people.map((r, i) => <tr key={i}><th scope="row" style={{ width: 280 }}>{roleName(r.role)}</th><td>{r.display_name}{r.email ? ` (${r.email})` : ""}</td></tr>)}</tbody></table></div> : <p className="small">No system owner, ISSM, ISSO or privacy officer assigned.</p>}
      <p className="small mut" style={{ marginTop: 16 }}>Content covers the topics of the DoD PIA (DD Form 2930) and OMB M-03-22. Transfer it to your component&apos;s official form if one is required.</p>
    </div>
  );
}
