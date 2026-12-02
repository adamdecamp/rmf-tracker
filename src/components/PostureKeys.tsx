import { trustedKeys, requireSigned, fingerprintText } from "@/lib/posture-report";
import { postureKeyAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/**
 * Public keys trusted to sign the posture reports of the organizations this one oversees. A report's checksum only shows
 * it wasn't changed; a signature by a trusted key shows which installation produced it.
 */
export function PostureKeys({ back, admin }: { back: string; admin: boolean }) {
  const keys = trustedKeys(), req = requireSigned();
  if (!admin && !keys.length) return null;
  return (
    <section className="card" id="keys" aria-labelledby="h-keys">
      <h2 id="h-keys">Signing keys</h2>
      <p className="small" style={{ marginTop: 0 }}>An organization whose RAMP has a signing key signs each report and targets file it produces: the organizations below sign their reports, the one above signs its targets. Trust its key here, after confirming the fingerprint with them by phone or in person, and its reports show as <b>signed by a trusted key</b>. A signature that doesn&apos;t verify is always refused.{req ? " Reports and targets not signed by a key trusted for their organization are refused." : ""}</p>
      {keys.length > 0 && <div className="tx"><table className="small">
        <thead><tr><th scope="col">Organization</th><th scope="col">Fingerprint (SHA-256)</th><th scope="col">Added</th><th scope="col">Note</th>{admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
        <tbody>{keys.map((k) => (
          <tr key={k.fingerprint}><td>{k.organization}</td><td className="mono">{fingerprintText(k.fingerprint)}</td><td className="nowrap">{k.added_at.slice(0, 10)}{k.added_by_name && <div className="mut">{k.added_by_name}</div>}</td><td>{k.note}</td>
            {admin && <td><form action={postureKeyAction}><Back to={`${back}#keys`} /><Hidden name="op" value="remove" /><Hidden name="fingerprint" value={k.fingerprint} /><button className="sm danger" aria-label={`Stop trusting the key for ${k.organization}`}>Remove</button></form></td>}</tr>))}</tbody>
      </table></div>}
      {admin && <>
        <form action={postureKeyAction} className="actions" style={{ marginTop: 8 }}>
          <Back to={`${back}#keys`} /><Hidden name="op" value="require" /><Hidden name="on" value={req ? "" : "1"} />
          <span className="small">{req ? "Signed reports and targets are required." : "Unsigned reports and targets are accepted."}</span>
          <button className="sm">{req ? "Accept unsigned files" : "Require reports and targets signed by a trusted key"}</button>
        </form>
        <details style={{ marginTop: 6 }}>
          <summary className="small">Trust a key before their first report arrives</summary>
          <p className="small">Their administrator gives you their public key (shown on their Security metrics page when signing is on). A key in a signed report can also be trusted from that report&apos;s page.</p>
          <form action={postureKeyAction} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <Back to={`${back}#keys`} /><Hidden name="op" value="trust" />
            <label className="f" style={{ flex: "1 1 200px" }}>Organization<input name="organization" required maxLength={200} placeholder="As named in its reports" /></label>
            <label className="f" style={{ flex: "1 1 200px" }}>Public key file (.pem)<input type="file" name="file" accept=".pem,.pub,.txt" /></label>
            <label className="f" style={{ flex: "2 1 300px" }}>Or paste it<textarea name="public_key" rows={2} placeholder="-----BEGIN PUBLIC KEY-----" /></label>
            <label className="f" style={{ flex: "1 1 200px" }}>Note<input name="note" maxLength={500} placeholder="e.g. fingerprint confirmed by phone with their ISSM" /></label>
            <button className="sm" style={{ marginBottom: 10 }}>Trust key</button>
          </form>
        </details>
      </>}
    </section>
  );
}
