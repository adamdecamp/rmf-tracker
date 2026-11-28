import { emassConfig } from "@/lib/emass-api";
import { networkMode } from "@/lib/network";
import { saveEmassSettings, testEmass } from "@/app/actions";
import { Back, Chip } from "@/components/ui";

export function EmassSettings({ back }: { back: string }) {
  const c = emassConfig();
  return (
    <div className="card">
      <h2>eMASS REST API</h2>
      <p className="small">Lets ISSOs and ISSMs push POA&amp;M items and milestones, and assessors push control test results, straight into eMASS (API v3.22) from each system&apos;s <b>eMASS</b> tab. eMASS issues the API key when the client certificate is registered.{networkMode() === "airgapped" && " Air-gapped mode: the server connects only to the eMASS address set here."}</p>
      <form action={saveEmassSettings}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">eMASS API address<input name="emass_url" defaultValue={c.url} placeholder="https://emass-api.example.mil" /></label>
          <label className="f">Service user-uid (fallback)<input name="emass_user_uid" defaultValue={c.userUid} placeholder="DoD ID of the service account" /></label>
          <div className="small" style={{ paddingTop: 18 }}>
            API key: {c.apiKeySet ? <Chip v="Set from RMF_EMASS_API_KEY" tone="ok" /> : <span className="mut">set RMF_EMASS_API_KEY</span>}<br />
            Client certificate: {c.cert ? <Chip v={c.cert.split(" ")[0]} tone="ok" /> : <span className="mut">set RMF_EMASS_PFX (+ RMF_EMASS_PFX_PASSPHRASE) or RMF_EMASS_CERT and RMF_EMASS_KEY</span>}
          </div>
        </div>
        <p className="small mut">Changes are recorded in eMASS under the signed-in user&apos;s DoD ID when their account has a CAC/PIV linked, and under the service user-uid otherwise. Secrets are read only from environment variables.</p>
        <label className="chk"><input type="checkbox" name="emass_verify" defaultChecked={c.verifyTls} /> Verify eMASS&apos;s TLS certificate (add DoD roots with NODE_EXTRA_CA_CERTS)</label>
        <div className="actions"><button className="pri">Save eMASS settings</button></div>
      </form>
      {c.url && <form action={testEmass} style={{ marginTop: 8 }}><Back to={back} /><button>Test connection to eMASS</button></form>}
    </div>
  );
}
