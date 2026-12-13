import { ldapConfig, ldapGroupRules } from "@/lib/ldap";
import { get } from "@/lib/db";
import { saveLdapSettings, testLdapServer, syncLdapAccounts } from "@/app/actions";
import { Back, Chip, KeyedSelect } from "@/components/ui";

/** Directory (LDAP) sign-in: administrators turn it on here and name the directory. Off by default. */
export function LdapSettings({ back }: { back: string }) {
  const c = ldapConfig();
  const gm = ldapGroupRules();
  const linked = get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE ldap_dn IS NOT NULL")?.n ?? 0;
  const fromGroups = (get<{ n: number }>("SELECT COUNT(*) AS n FROM system_roles WHERE source = 'ldap'")?.n ?? 0) + (get<{ n: number }>("SELECT COUNT(*) AS n FROM org_roles WHERE source = 'ldap'")?.n ?? 0);
  return (
    <div className="card">
      <h2>Directory sign-in (LDAP) {c.enabled ? <Chip v="On" tone="ok" /> : <Chip v="Off" />}</h2>
      <p className="small">Lets people sign in on the usual sign-in form with their directory password (Active Directory or another LDAP v3 directory). RAMP binds with a service account, finds the person by their login name under the search base, and checks their password by binding as them. Passwords are never stored. The connection is encrypted: <code>ldaps://</code>, or <code>ldap://</code> with StartTLS (plain <code>ldap://</code> is accepted only for a directory on this same machine, for testing). The server connects only to this directory, in either network mode.</p>
      <p className="small mut">Accounts linked to the directory sign in only through it. Administrators and external assessors keep their local passwords, so someone can still sign in if the directory is down. {linked} account(s) are linked now.</p>
      <form action={saveLdapSettings}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Directory sign-in<KeyedSelect name="ldap_enabled" defaultValue={c.enabled ? "1" : "0"}><option value="0">Off</option><option value="1">On</option></KeyedSelect></label>
          <label className="f">Directory address<input name="ldap_url" defaultValue={c.url} placeholder="ldaps://dc1.example.test" /></label>
          <label className="f">Login name attribute<input name="ldap_user_attr" defaultValue={c.userAttr} placeholder="sAMAccountName or uid" /></label>
          <label className="f">Service account DN<input name="ldap_bind_dn" defaultValue={c.bindDn} placeholder="CN=svc-ramp,OU=Service,DC=example,DC=test" autoComplete="off" /></label>
          <label className="f">Search base DN<input name="ldap_base_dn" defaultValue={c.baseDn} placeholder="OU=Staff,DC=example,DC=test" /></label>
          <div className="small" style={{ paddingTop: 20 }}>Service account password: {c.passwordSet ? <Chip v="Set from RMF_LDAP_BIND_PASSWORD" tone="ok" /> : <span className="mut">set RMF_LDAP_BIND_PASSWORD</span>}</div>
        </div>
        <label className="chk"><input type="checkbox" name="ldap_starttls" defaultChecked={c.startTls} /> Use StartTLS (for an <code>ldap://</code> address)</label>
        <label className="chk"><input type="checkbox" name="ldap_verify" defaultChecked={c.verifyTls} /> Verify the directory&apos;s TLS certificate (add your roots with NODE_EXTRA_CA_CERTS)</label>
        <label className="chk"><input type="checkbox" name="ldap_link" defaultChecked={c.link} /> Link existing staff accounts whose username matches their directory login name, the first time the directory accepts them (their local password stops working)</label>
        <label className="chk"><input type="checkbox" name="ldap_provision" defaultChecked={c.provision} /> Create an account on first sign-in for people in the directory who have none. New accounts get no system roles until someone assigns them, or a group below grants them.</label>
        <h3>Roles from directory groups</h3>
        <p className="small">Same rules as single sign-on: one rule a line, matched against each group in the person&apos;s <code>memberOf</code>, by full DN or by its CN. At each directory sign-in, roles are granted for the groups the person is in, and roles that groups granted earlier are removed when the group is gone. Roles assigned by hand are never removed.</p>
        <div className="small">{gm.rules.length} rule(s){gm.errors.length ? <span style={{ color: "var(--bad)" }}> · {gm.errors.length} problem(s): {gm.errors[0]}</span> : ""} · {fromGroups} role(s) currently granted by directory groups</div>
        <label className="f">Group mapping<textarea name="ldap_group_map" rows={5} defaultValue={c.groupMap} className="mono" placeholder={"# examples\nRMF-Admins = admin\nRMF-Users = signin\nRMF-DMA-ISSO = ISSO @ DMA"} /></label>
        <label className="chk"><input type="checkbox" name="ldap_require_group" defaultChecked={c.requireGroup} /> Allow directory sign-in only for members of a mapped group</label>
        <div className="actions"><button className="pri">Save directory settings</button></div>
      </form>
      {c.url && (
        <form action={testLdapServer} style={{ marginTop: 8 }} className="actions">
          <Back to={back} />
          <label className="f" style={{ margin: 0 }}><span className="sr-only">Login name to look up (optional)</span><input name="probe" placeholder="Login name to look up (optional)" /></label>
          <button>Test the directory connection</button>
        </form>
      )}
      {c.enabled && linked > 0 && (
        <form action={syncLdapAccounts} style={{ marginTop: 8 }}>
          <Back to={back} />
          <button>Check linked accounts now</button> <span className="small mut">Disables accounts whose directory entry is gone or disabled, and ends their sessions (AC-2). Accounts are never re-enabled here.</span>
        </form>
      )}
    </div>
  );
}
