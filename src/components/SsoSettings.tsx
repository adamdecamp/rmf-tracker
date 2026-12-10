import { oidcConfig, oidcSecretSet, groupRules, MATCH_FIELDS, MATCH_LABEL, CALLBACK_PATH } from "@/lib/oidc";
import { networkMode } from "@/lib/network";
import { get } from "@/lib/db";
import { saveSsoSettings, testSso } from "@/app/actions";
import { Back, Chip, KeyedSelect } from "@/components/ui";

export function SsoSettings({ back }: { back: string }) {
  const c = oidcConfig();
  const gm = groupRules();
  const fromGroups = (get<{ n: number }>("SELECT COUNT(*) AS n FROM system_roles WHERE source = 'sso'")?.n ?? 0) + (get<{ n: number }>("SELECT COUNT(*) AS n FROM org_roles WHERE source = 'sso'")?.n ?? 0);
  const linked = get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE oidc_sub IS NOT NULL")?.n ?? 0;
  return (
    <div className="card">
      <h2>Single sign-on (OpenID Connect) {c.enabled ? <Chip v="On" tone="ok" /> : <Chip v="Off" />}</h2>
      <p className="small">Lets users sign in through your identity provider (Entra ID, ADFS, Okta, Ping, Keycloak or any OpenID Connect IdP, including one that itself requires CAC/PIV). Uses the authorization code flow with PKCE. ID tokens are checked against the IdP&apos;s published keys, issuer, audience, expiry and a one-time nonce. {linked} account(s) are linked so far.</p>
      <p className="small mut">SAML is not supported; most IdPs that offer SAML also offer OpenID Connect for the same application.{networkMode() === "airgapped" && " Air-gapped mode: the server connects only to the IdP set here, which should be inside the enclave."}</p>
      <form action={saveSsoSettings}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Single sign-on<KeyedSelect name="oidc_enabled" defaultValue={c.enabled ? "1" : "0"}><option value="0">Off</option><option value="1">On</option></KeyedSelect></label>
          <label className="f">Issuer URL<input name="oidc_issuer" defaultValue={c.issuer} placeholder="https://login.example.mil/realms/dod" /></label>
          <label className="f">Client ID<input name="oidc_client_id" defaultValue={c.clientId} autoComplete="off" /></label>
          <label className="f">Client authentication<KeyedSelect name="oidc_auth_method" defaultValue={c.authMethod}><option value="client_secret_basic">Client secret (HTTP Basic)</option><option value="client_secret_post">Client secret (form post)</option><option value="none">None (public client, PKCE only)</option></KeyedSelect></label>
          <div className="small" style={{ paddingTop: 20 }}>Client secret: {oidcSecretSet() ? <Chip v="Set from RMF_OIDC_CLIENT_SECRET" tone="ok" /> : <span className="mut">set the RMF_OIDC_CLIENT_SECRET environment variable. It is never stored in the database.</span>}</div>
          <label className="f">Scopes<input name="oidc_scopes" defaultValue={c.scope} /></label>
          <label className="f">App address<input name="app_base_url" defaultValue={c.baseUrl} placeholder="https://rmf.example.mil" /></label>
          <div className="small" style={{ paddingTop: 20 }}>Redirect URI to register with the IdP:<div className="mono">{c.redirectUri || `(app address)${CALLBACK_PATH}`}</div></div>
          <label className="f">Button text<input name="oidc_label" defaultValue={c.label} maxLength={60} /></label>
          <label className="f">Match accounts on claim<input name="oidc_match_claim" defaultValue={c.matchClaim} placeholder="preferred_username, upn, email" /></label>
          <label className="f">…against the account&apos;s<KeyedSelect name="oidc_match_field" defaultValue={c.matchField}>{MATCH_FIELDS.map((f) => <option key={f} value={f}>{MATCH_LABEL[f]}</option>)}</KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="oidc_provision" defaultChecked={c.provision} /> Create an account on first sign-in when none matches (username or email matching only). New accounts get no system roles until someone assigns them.</label>
        <label className="chk"><input type="checkbox" name="oidc_required" defaultChecked={c.required} /> Require single sign-on for all non-administrator accounts. Administrators keep an audited password break-glass.</label>
        <h3>Roles from identity-provider groups</h3>
        <p className="small">Map directory groups to RAMP access. At each SSO sign-in, roles are granted for the groups the person is in, and roles that groups granted earlier are removed when the group is gone. Roles assigned by hand are never removed. One rule per line: <span className="mono">group = admin</span>, <span className="mono">group = signin</span>, or <span className="mono">group = ROLE @ system</span> (system by acronym, exact name or #id). Group names are matched without regard to case; use the exact value your IdP sends (a name, a distinguished name, or an Entra ID object ID).</p>
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Groups claim<input name="oidc_groups_claim" defaultValue={c.groupsClaim} placeholder="groups" /></label>
          <div className="small" style={{ paddingTop: 20 }}>{gm.rules.length} rule(s){gm.errors.length ? <span style={{ color: "var(--bad)" }}> · {gm.errors.length} problem(s): {gm.errors[0]}</span> : ""} · {fromGroups} role(s) currently granted by groups</div>
        </div>
        <label className="f">Group mapping<textarea name="oidc_group_map" rows={6} defaultValue={c.groupMap} className="mono" placeholder={"# examples\nRMF-Admins = admin\nRMF-Users = signin\nRMF-DMA-ISSO = ISSO @ DMA\nRMF-DMA-AO = AO @ DMA\nRMF-NAVWAR-ISSM = ISSM @ unit NAVWAR\nRMF-PMO-SCA = SCA @ unit Navy / NAVWAR / PMO"} /></label>
        <label className="chk"><input type="checkbox" name="oidc_require_group" defaultChecked={c.requireGroup} /> Allow SSO sign-in only for members of a mapped group (any rule, including signin)</label>
        <p className="small mut">After the first sign-in an account is bound to the IdP&apos;s subject identifier, so a later change to the matching claim cannot move the account to someone else. When accounts are matched on the <code>email</code> claim, an address the IdP marks unverified (<code>email_verified</code> false) is refused. Unlink it on the Users page if a person&apos;s IdP identity changes.</p>
        <div className="actions"><button className="pri">Save single sign-on settings</button></div>
      </form>
      {c.issuer && <form action={testSso} style={{ marginTop: 8 }}><Back to={back} /><button>Test connection to the IdP</button></form>}
    </div>
  );
}
