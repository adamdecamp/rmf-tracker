import { apiSettings, allTokens, LIMIT_MAX_DAYS } from "@/lib/api";
import { apiSettingsAction, apiTokenAction } from "@/app/actions";
import { Back, Hidden, fmtDate } from "@/components/ui";

/** Turn the API on or off, cap token lifetimes, and see or revoke every active token. */
export function ApiSettings({ back }: { back: string }) {
  const s = apiSettings();
  const tokens = allTokens();
  return (
    <div className="card" id="api-settings">
      <h2>API access</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        Users create personal access tokens on their account page for scripts and integrations: listing systems, reading POA&amp;M items and control status, and importing scans and STIG checklists under <span className="mono">/api/v1</span>.
        A token acts as its owner, with the same roles. Only a SHA-256 fingerprint of each token is stored, and every API request is audited.
      </p>
      <form action={apiSettingsAction} className="row">
        <Back to={`${back}#api-settings`} />
        <label className="chk auto"><input type="checkbox" name="api_enabled" defaultChecked={s.enabled} /> Allow API access</label>
        <label className="f">Longest token lifetime (days)<input type="number" name="api_max_days" min={1} max={LIMIT_MAX_DAYS} defaultValue={s.maxDays} required /></label>
        <button className="auto pri" style={{ marginBottom: 10 }}>Save</button>
      </form>
      <h3 className="small" style={{ margin: "10px 0 4px" }}>Active tokens ({tokens.length})</h3>
      {tokens.length ? (
        <table className="small">
          <thead><tr><th scope="col">Owner</th><th scope="col">Name</th><th scope="col">Scope</th><th scope="col">Expires</th><th scope="col">Last used</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{tokens.map((t) => (
            <tr key={t.id}>
              <td>{t.username}</td><td>{t.name} <span className="mono mut">{t.prefix}…</span></td><td>{t.scope}</td><td className="nowrap">{t.expires_at.slice(0, 10)}</td>
              <td className="nowrap">{t.last_used_at ? fmtDate(t.last_used_at) : "Never"}</td>
              <td><form action={apiTokenAction}><Back to={`${back}#api-settings`} /><Hidden name="op" value="revoke" /><Hidden name="token_id" value={t.id} /><button className="sm danger" aria-label={`Revoke ${t.username}'s token ${t.name}`}>Revoke</button></form></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="small mut">None.</p>}
    </div>
  );
}
