// Pure rules for LDAP sign-in and account sync: the server address, the user search, what an entry says about the
// person (name, email, groups, disabled in Active Directory) and which local accounts LDAP signs in. No network.
import type { Entry, Filter } from "./ldap-ber-core";

const loopback = (h: string) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(h);

/**
 * The directory's address: ldaps:// (TLS from the start), or ldap:// with StartTLS. Plain ldap:// without StartTLS is
 * allowed only to this machine, for testing: passwords never cross a network in the clear.
 */
export function checkLdapUrl(raw: string, startTls: boolean): { url: string; host: string; port: number; tls: "ldaps" | "starttls" | "none" } | { problem: string } {
  const url = raw.trim().replace(/\/+$/, "");
  let p: URL;
  try { p = new URL(url); } catch { return { problem: "The directory address is not a URL, such as ldaps://dc1.example.test." }; }
  if (p.protocol !== "ldaps:" && p.protocol !== "ldap:") return { problem: "The directory address must start with ldaps:// or ldap://." };
  if (p.username || p.password || (p.pathname && p.pathname !== "/") || p.search || p.hash) return { problem: "Give only the directory's host and port in the address; the bind account and base DN have their own fields." };
  const host = p.hostname.replace(/^\[|\]$/g, "");
  if (!host) return { problem: "The directory address has no host." };
  if (p.protocol === "ldaps:") return { url, host, port: Number(p.port) || 636, tls: "ldaps" };
  if (startTls) return { url, host, port: Number(p.port) || 389, tls: "starttls" };
  if (loopback(host)) return { url, host, port: Number(p.port) || 389, tls: "none" };
  return { problem: "Use ldaps://, or turn on StartTLS: passwords must not cross the network unencrypted." };
}

/** An attribute name (RFC 4512 descr), such as sAMAccountName or uid. */
export const checkAttr = (a: string) => /^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(a);

/** A DN as typed: not empty, no control characters, of a sensible length. Its syntax is the directory's to judge. */
export const checkDn = (dn: string) => dn.trim().length > 0 && dn.length <= 1024 && !/[\u0000-\u001f]/.test(dn);

/** The search for one person: a person object whose login attribute equals what they typed. */
export const userFilter = (attr: string, username: string): Filter => ({ and: [{ eq: ["objectClass", "person"] }, { eq: [attr, username] }] });

export const ENTRY_ATTRS = ["displayName", "cn", "mail", "memberOf", "userAccountControl"];

/** What an entry says about its person. */
export function entryProfile(e: Entry) {
  const one = (k: string) => (e.attrs[k.toLowerCase()]?.[0] ?? "").trim();
  const uac = Number(one("userAccountControl") || 0);
  return {
    displayName: one("displayName") || one("cn"),
    email: /^[^\s@]+@[^\s@]+$/.test(one("mail")) ? one("mail") : null,
    // Active Directory's ACCOUNTDISABLE flag (0x2) on userAccountControl.
    disabled: Number.isFinite(uac) && (uac & 2) === 2,
    groups: entryGroups(e),
  };
}

/** Group names to match against the group map: each memberOf DN as it is, and its first CN on its own. */
export function entryGroups(e: Entry): string[] {
  const out = new Set<string>();
  for (const dn of e.attrs.memberof ?? []) {
    out.add(dn);
    const cn = /^\s*cn=((?:\\.|[^,\\])+)/i.exec(dn)?.[1];
    if (cn) out.add(cn.replace(/\\(.)/g, "$1").trim());
  }
  return [...out];
}

/** A local username for a new account made from the directory: the login name if it already fits RAMP's rule. */
export const usernameOk = (u: string) => /^[A-Za-z0-9._-]{3,64}$/.test(u);

/**
 * Which way a sign-in goes. Accounts linked to the directory sign in only through it (their local password is never
 * used). With "link" on, other staff accounts sign in through the directory too and are linked the first time it
 * accepts them; administrators and external assessors keep their local passwords, so someone can still sign in when
 * the directory is down. An unknown username goes to the directory only when it may create accounts.
 */
export function signInRoute(local: { ldap_dn: string | null; is_admin: number; external_org?: string | null } | undefined, o: { enabled: boolean; provision: boolean; link: boolean }): "local" | "ldap" | "unknown" {
  if (!o.enabled) return local ? "local" : "unknown";
  if (local) return local.ldap_dn || (o.link && !local.is_admin && !local.external_org) ? "ldap" : "local";
  return o.provision ? "ldap" : "unknown";
}
