import { savePkiSettings, pkiFiles } from "@/app/actions";
import { getSetting } from "@/lib/db";
import { networkMode } from "@/lib/network";
import { pkiConfig, transport, trustStore, crlAutoState, CRL_DIR } from "@/lib/pki";
import { Back, Chip, Hidden, KeyedSelect } from "./ui";

export function PkiSettings({ back }: { back: string }) {
  const cfg = pkiConfig();
  const t = transport();
  const store = trustStore();
  const now = Date.now();
  return (
    <div className="card" id="pki">
      <h2>CAC / PIV sign-in</h2>
      <p className="small">Certificate transport: {t === "front" ? <Chip v="Built-in TLS front" tone="ok" /> : t === "proxy" ? <Chip v={`Reverse proxy header ${process.env.RMF_CLIENT_CERT_HEADER}`} tone="ok" /> : <Chip v="Not configured" tone="bad" />}
        {t === "none" && <span className="mut"> Start with RMF_TLS_CERT and RMF_TLS_KEY (built-in HTTPS), or set RMF_CLIENT_CERT_HEADER behind IIS or nginx. See the README.</span>}</p>
      <form action={savePkiSettings}>
        <Back to={back} />
        <div className="row">
          <label className="f">Certificate sign-in<KeyedSelect name="cert_login" defaultValue={cfg.enabled ? "on" : "off"}><option value="off">Off</option><option value="on">On</option></KeyedSelect></label>
          <label className="f">Revocation checking<KeyedSelect name="cert_revocation" defaultValue={cfg.revocation}><option value="require">Require a revocation check: a current CRL, or OCSP in connected mode (fail closed)</option><option value="off">Off (not recommended)</option></KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="cert_required" defaultChecked={cfg.requireForUsers} /> Require CAC/PIV for all non-administrator accounts (IA-2(12)). Administrators keep an audited password break-glass.</label>
        <label className="f">Extra CRL URLs (connected mode, one per line)<textarea name="crl_urls" defaultValue={getSetting("crl_urls") ?? ""} style={{ minHeight: 40 }} /></label>
        <label className="chk"><input type="checkbox" name="crl_auto" defaultChecked={crlAutoState().enabled} /> Download CRLs automatically (connected mode): every 12 hours, and sooner when a loaded CRL is within 6 hours of its next update. Its hosts must be on the outbound allow list.</label>
        {crlAutoState().result && <p className="small mut" style={{ marginTop: 0 }}>Last automatic download: {crlAutoState().result}</p>}
        <button className="pri">Save CAC/PIV settings</button>
      </form>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <form action={pkiFiles}>
          <Back to={back} /><Hidden name="op" value="ca" />
          <h3>Trusted CAs</h3>
          <p className="small mut">Import the DoD PKI root and intermediate CA bundle (.p7b/.pem from DoD Cyber Exchange PKE), or your agency's Federal PKI bundle. Only imported CAs are trusted; the operating system store is not used.</p>
          <div className="row"><input type="file" name="file" aria-label="Trusted CA certificates" multiple required accept=".p7b,.p7c,.pem,.cer,.crt,.der" /><button className="auto">Import</button></div>
        </form>
        <form action={pkiFiles}>
          <Back to={back} /><Hidden name="op" value="crl" />
          <h3>Certificate revocation lists</h3>
          <p className="small mut">Upload CRLs (.crl, DER or PEM), or have a scheduled job copy them into <span className="mono">{CRL_DIR}</span>. The folder is reread automatically.</p>
          <div className="row"><input type="file" name="file" aria-label="Certificate revocation lists" multiple required accept=".crl,.pem" /><button className="auto">Upload</button></div>
        </form>
      </div>
      {networkMode() === "connected" && (
        <form action={pkiFiles} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="op" value="refresh-crls" /><button className="sm">Download CRLs from distribution points</button> <span className="small mut">Add the CRL host (for DoD, crl.disa.mil) to the allowed outbound hosts first.</span></form>
      )}
      <div className="tw" style={{ marginTop: 12, maxHeight: 360 }}><table className="small">
        <thead><tr><th scope="col">CA</th><th scope="col">Type</th><th scope="col">Expires</th><th scope="col">CRL</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{store.cas.map((c) => {
          const next = c.crl?.nextUpdate?.getTime();
          return (
            <tr key={c.fingerprint}>
              <td>{c.cn}<div className="mut mono" style={{ fontSize: 11 }}>{c.fingerprint.slice(0, 23)}…</div></td>
              <td>{c.root ? "Root" : "Intermediate"}</td>
              <td className="nowrap">{c.validTo.slice(0, 10)}</td>
              <td>{c.crl ? <Chip v={next && next < now ? `Expired ${new Date(next).toISOString().slice(0, 10)}` : `Current to ${next ? new Date(next).toISOString().slice(0, 10) : "?"}`} tone={next && next < now ? "bad" : "ok"} /> : c.root ? <span className="mut">optional</span> : <Chip v="Missing" tone={cfg.revocation === "require" ? "bad" : ""} />}</td>
              <td><form action={pkiFiles}><Back to={back} /><Hidden name="op" value="remove-ca" /><Hidden name="fingerprint" value={c.fingerprint} /><button className="sm danger" aria-label={`Remove trusted CA ${c.cn}`}>Remove</button></form></td>
            </tr>
          );
        })}</tbody>
      </table>{!store.cas.length && <div className="empty">No CAs imported.</div>}</div>
    </div>
  );
}
