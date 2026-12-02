import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { sdrFor } from "@/lib/fedramp26";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Security Decision Record" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * The FedRAMP Security Decision Record in human-readable form (SDR-CSO-FRR asks for both human-readable and JSON): the same
 * content as the JSON export, from the recorded responses, selected controls and PPSM registry.
 */
export default async function Sdr({ params }: { params: Promise<{ id: string }> }) {
  const { sys, u } = await loadSystem(params);
  const r = sdrFor(sys.id, u.display_name);
  if (!r) return <div className="card empty">Record the system&apos;s FedRAMP certification type, path and class in its <Link href={`/systems/${sys.id}/prepare`}>registration profile</Link> first.</div>;
  const { sdr, gaps, profile } = r;
  const name = new Map(r.rules.map((x) => [x.id, x.name]));
  const kname = new Map(r.ksis.map((x) => [x.id, x.name]));
  return (
    <div style={{ maxWidth: 1000 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/fedramp/sdr`}>Download JSON</a>
        <Link className="btn sm" href={`/systems/${sys.id}/fedramp?show=open`}>Rules needing a response</Link>
      </div>
      {(!gaps.uri || gaps.rules.length > 0 || gaps.ksis.length > 0) && <div className="note noprint">
        Not complete yet:{!gaps.uri && " the Certification Package Overview URI isn't recorded (registration profile), and the JSON schema requires it;"}
        {gaps.rules.length > 0 && ` ${gaps.rules.length} applicable rule(s) have no response;`}{gaps.ksis.length > 0 && ` ${gaps.ksis.length} KSI(s) have no response;`} those are left out of the record.
      </div>}
      <h2 className="doc-title">Security Decision Record</h2>
      <p><b>{sys.name}{sys.acronym && ` (${sys.acronym})`}</b> · FedRAMP {profile.type}, {profile.path} path, Class {profile.cls} · SDR-CSO-FRR</p>
      <p className="small">Version {sdr.metadata.version} · last updated {sdr.metadata.lastUpdated} · source: {sdr.metadata.updateSource}{sdr.certificationPackageOverviewUri ? <> · Certification Package Overview: <span className="mono">{sdr.certificationPackageOverviewUri}</span></> : ""}</p>
      <p className="small mut">Drawn from the responses the system team recorded in RAMP; independent assessment statements are not part of it. The JSON follows FedRAMP&apos;s draft schema (FedRAMP/schemas, 2026-06-24).</p>

      <h2>FedRAMP rules ({sdr.fedRampRequirements.length})</h2>
      <table className="small"><thead><tr><th scope="col">Rule</th><th scope="col">Status</th><th scope="col">Implementation</th><th scope="col">Verification</th></tr></thead>
        <tbody>{sdr.fedRampRequirements.map((x) => <tr key={x.frrID}><th scope="row" className="mono" style={{ fontWeight: 400 }}>{x.frrID}<div className="mut" style={{ fontFamily: "inherit" }}>{name.get(x.frrID)}</div></th><td>{x.frrImplementationStatus}</td><td style={pre}>{x.frrImplementation.join("\n")}</td><td>{x.frrValidation.join(" ") || <span className="mut">Not yet verified</span>}</td></tr>)}</tbody></table>

      {"keySecurityIndicators" in sdr && sdr.keySecurityIndicators && <>
        <h2>Key Security Indicators ({sdr.keySecurityIndicators.length})</h2>
        <table className="small"><thead><tr><th scope="col">Indicator</th><th scope="col">Status</th><th scope="col">Measures</th><th scope="col">Verification</th></tr></thead>
          <tbody>{sdr.keySecurityIndicators.map((x) => <tr key={x.ksiId}><th scope="row" className="mono" style={{ fontWeight: 400 }}>{x.ksiId}<div className="mut" style={{ fontFamily: "inherit" }}>{kname.get(x.ksiId)}</div></th><td>{x.ksiImplementationStatus}</td><td style={pre}>{x.ksiImplementation.join("\n")}</td><td>{x.ksiValidation.join(" ") || <span className="mut">Not yet verified</span>}</td></tr>)}</tbody></table>
      </>}

      {"securityControls" in sdr && sdr.securityControls && <>
        <h2>Rev5 controls ({sdr.securityControls.length})</h2>
        <table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Status</th><th scope="col">Parameter values</th><th scope="col">Implementation</th></tr></thead>
          <tbody>{sdr.securityControls.map((x) => <tr key={x.controlId}><th scope="row" style={{ fontWeight: 400 }}>{x.controlId}</th><td>{x.controlImplementationStatus ?? <span className="mut">see text</span>}</td>
            <td className="mono">{(x.parameterValues ?? []).map((p) => `${p.parameterId}: ${p.parameterValue}`).join("\n")}</td><td style={pre}>{x.controlImplementationDescription ?? ""}</td></tr>)}</tbody></table>
      </>}

      {"portsAndProtocols" in sdr && sdr.portsAndProtocols && <>
        <h2>Ports and protocols ({sdr.portsAndProtocols.length})</h2>
        <table className="small"><thead><tr><th scope="col">Service</th><th scope="col">Port</th><th scope="col">Protocol</th><th scope="col">Purpose</th></tr></thead>
          <tbody>{sdr.portsAndProtocols.map((p, i) => <tr key={i}><th scope="row" style={{ fontWeight: 400 }}>{p.serviceName}</th><td>{p.portNumber}</td><td>{p.transportProtocol}</td><td>{p.purpose ?? ""}</td></tr>)}</tbody></table>
      </>}
    </div>
  );
}
