import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, getSetting } from "@/lib/db";
import { interconnectPicture } from "@/lib/interconnect";
import { highWater, roleName } from "@/lib/rmf";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Interconnection agreement summary" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * One interconnection as an agreement summary (CA-3; NIST SP 800-47 Rev. 1): both systems, how they connect, the data
 * exchanged, the controls on the exchange, the agreement's terms and the open issues, with signature lines. It drafts
 * or accompanies the agreement; the signed ISA or MOU stays the authority.
 */
export default async function Isa({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const { list, check } = interconnectPicture(sys.id);
  const c = list.find((x) => x.id === Number(sp.ic)) ?? list.find((x) => x.status !== "Disconnected") ?? list[0];
  if (!c) return <div className="card empty">No interconnections recorded. Add one on the Interconnections tab.</div>;
  const k = check.get(c.id)!;
  const impact = highWater(sys.conf, sys.integ, sys.avail);
  const owners = all<{ role: string; who: string }>("SELECT DISTINCT r.role, u.display_name AS who FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 AND r.role IN ('AO','SO','ISSM') ORDER BY CASE r.role WHEN 'AO' THEN 0 WHEN 'SO' THEN 1 ELSE 2 END, u.display_name", sys.id);
  const issues = [...k.issues, k.partnerIssue].filter((x): x is string => !!x);
  const row = (label: string, v: React.ReactNode) => <tr><th scope="row" style={{ width: 230 }}>{label}</th><td>{v}</td></tr>;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <Link className="btn sm" href={`/systems/${sys.id}/interconnections?edit=${c.id}`}>Open the interconnection</Link>
        {list.length > 1 && <span className="small">Other interconnections: {list.filter((x) => x.id !== c.id).slice(0, 12).map((x) => <Link key={x.id} href={`?ic=${x.id}`} style={{ marginRight: 8 }}>{x.name}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Interconnection Agreement Summary</h2>
      <p><b>{c.name}</b>: {sys.name}{sys.acronym && ` (${sys.acronym})`} and {c.partner_system || "the partner system"}{c.partner_org && ` of ${c.partner_org}`} · CA-3, NIST SP 800-47 Rev. 1</p>
      <p className="small">This summary is drawn from the interconnection record. {c.agreement_type && c.agreement_type !== "None" ? `The signed ${c.agreement_type}${c.agreement_ref ? ` (${c.agreement_ref})` : ""} remains the authority.` : "No signed agreement is recorded yet; this summary can serve as the draft."}</p>

      <h2>1. The systems</h2>
      <div className="tx"><table className="small">
        <thead><tr><th scope="col">Attribute</th><th scope="col">{sys.acronym || sys.name}</th><th scope="col">{c.partner_system || "Partner system"}</th></tr></thead>
        <tbody>
          <tr><th scope="row">Organization</th><td>{getSetting("org_name") || "Not recorded"}</td><td>{c.partner_org || "Not recorded"}</td></tr>
          <tr><th scope="row">Authorization</th><td>{sys.ato_status}{sys.ato_expiration ? `, until ${sys.ato_expiration}` : ""}</td><td>{c.partner_ato}{c.partner_ato_expiration ? `, until ${c.partner_ato_expiration}` : ""}</td></tr>
          <tr><th scope="row">Impact (FIPS 199)</th><td>{impact ?? "Not categorized"}</td><td>{c.partner_impact || "Not recorded"}</td></tr>
          <tr><th scope="row">Points of contact</th><td>{owners.length ? owners.map((o) => `${roleName(o.role)}: ${o.who}`).join("; ") : "Not assigned"}</td><td>{c.partner_poc || "Not recorded"}</td></tr>
        </tbody>
      </table></div>

      <h2>2. The interconnection</h2>
      <table className="small" style={{ maxWidth: 860 }}>
        <tbody>
          {row("Status", c.status)}
          {row("Direction of data flow", c.direction)}
          {row("Connection method", c.method || "Not recorded")}
          {row("Ports, protocols and services", c.ports ? <span style={pre}>{c.ports}</span> : "Not recorded")}
          {row("Cross-domain solution", c.cds ? `${c.cds_product || "Product not recorded"}${c.cds_baseline ? `; ${c.cds_baseline}` : ""}` : "None")}
        </tbody>
      </table>

      <h2>3. Information exchanged</h2>
      <table className="small" style={{ maxWidth: 860 }}>
        <tbody>
          {row("Data", c.data_types ? <span style={pre}>{c.data_types}</span> : "Not recorded")}
          {row("Highest classification", c.classification)}
          {row("Personally identifiable information", c.pii_shared ? "Shared; privacy requirements apply on both sides" : "Not shared")}
        </tbody>
      </table>

      <h2>4. Security controls on the exchange</h2>
      {c.security_controls ? <p style={pre}>{c.security_controls}</p> : <p className="mut">No controls recorded for the exchange.</p>}

      <h2>5. Agreement terms</h2>
      <table className="small" style={{ maxWidth: 860 }}>
        <tbody>
          {row("Agreement", `${c.agreement_type || "None"}${c.agreement_ref ? ` (${c.agreement_ref})` : ""}`)}
          {row("Signed", c.signed_date ?? "Not signed")}
          {row("Expires", c.expiration_date ?? "No end date recorded")}
          {row("Last annual review", c.last_review ?? "None recorded")}
          {row("Where it stands", k.state)}
        </tbody>
      </table>
      {c.notes && <p className="small" style={pre}>{c.notes}</p>}

      <h2>6. Open issues</h2>
      {issues.length ? <ul>{issues.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p>None found in the record.</p>}

      <h2>7. Signatures</h2>
      <table className="small" style={{ maxWidth: 760 }}>
        <thead><tr><th scope="col">For</th><th scope="col">Name and title</th><th scope="col">Signature</th><th scope="col">Date</th></tr></thead>
        <tbody>
          <tr><td>{sys.acronym || sys.name}</td><td>{c.local_signatory || ""}</td><td style={{ height: 36 }} /><td /></tr>
          <tr><td>{c.partner_system || "Partner system"}</td><td>{c.partner_signatory || ""}</td><td style={{ height: 36 }} /><td /></tr>
        </tbody>
      </table>
    </div>
  );
}
