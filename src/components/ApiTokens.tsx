import { cookies, headers } from "next/headers";
import { myTokens, apiSettings, tokenFacts } from "@/lib/api";
import { parseKinds, siteAddressOf, feedAddress } from "@/lib/calendar";
import type { User } from "@/lib/auth";
import { apiTokenAction } from "@/app/actions";
import { Back, Chip, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

const state = (t: { revoked_at: string | null; expires_at: string }) => (t.revoked_at ? "Revoked" : t.expires_at <= new Date().toISOString().slice(0, 19).replace("T", " ") ? "Expired" : "Active");

/**
 * Personal access tokens for scripts and integrations, and calendar links (account page). `kinds` is the kinds of
 * event chosen on My work for a calendar link just created there.
 */
export async function ApiTokens({ u, kinds }: { u: User; kinds?: string }) {
  const s = apiSettings();
  const mine = myTokens(u);
  if (!s.enabled && !mine.length) return null;
  const fresh = (await cookies()).get("rmf_new_token")?.value;
  // A calendar token is shown as the address to subscribe to; any other as the token itself.
  const facts = fresh ? tokenFacts(fresh) : null;
  const site = facts?.scope === "calendar" ? siteAddressOf(await headers()) : "";
  const feed = facts?.scope === "calendar" && site ? feedAddress(site, fresh!, parseKinds(kinds ? [kinds] : []).kinds) : null;
  return (
    <div className="card" id="api" style={{ minWidth: 0 /* lets the token table scroll inside the card on a narrow screen */ }}>
      <h2>API tokens</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        For scripts and integrations, such as pushing weekly ACAS scans. A token acts as you, with your roles; send it as <span className="mono">Authorization: Bearer rmft_…</span>.
        Read tokens list systems, POA&amp;M items and control status; import tokens can also import scans and STIG checklists. A calendar token only reads your calendar of due dates, as an address a calendar program subscribes to. {!s.enabled && <b>API access is currently turned off by your administrator.</b>}
      </p>
      {fresh && feed && (
        <div className="note" role="alert">
          <b>Your new calendar link.</b> Copy this address now: it won&apos;t be shown again, and only a fingerprint of its token is stored.
          <div className="mono" style={{ wordBreak: "break-all", margin: "6px 0", userSelect: "all" }}>{feed}</div>
          <p className="small" style={{ margin: "0 0 6px" }}>
            In your calendar program, add a calendar from the internet (in Outlook: Add calendar, then Subscribe from web or From Internet) and paste the address.
            A web calendar fetches it from its own servers, so those must be able to reach this site; a desktop program fetches it from your computer.
            Anyone holding the address can read your due dates until it expires on {facts!.expires_at.slice(0, 10)}, so keep it to yourself, and revoke it below if it gets out.
          </p>
          <form action={apiTokenAction}><Back to="/account#api" /><Hidden name="op" value="copied" /><button className="sm">Done, I&apos;ve copied it</button></form>
        </div>
      )}
      {fresh && !feed && (
        <div className="note" role="alert">
          <b>Your new token.</b> Copy it now: it won&apos;t be shown again, and only a fingerprint of it is stored.
          <div className="mono" style={{ wordBreak: "break-all", margin: "6px 0", userSelect: "all" }}>{fresh}</div>
          <form action={apiTokenAction}><Back to="/account#api" /><Hidden name="op" value="copied" /><button className="sm">Done, I&apos;ve copied it</button></form>
        </div>
      )}
      {mine.length > 0 && (
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Name</th><th scope="col">Scope</th><th scope="col">Expires</th><th scope="col">Last used</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{mine.map((t) => { const st = state(t); return (
            <tr key={t.id} className={st === "Active" ? undefined : "dim"}>
              <td>{t.name} <span className="mono mut">{t.prefix}…</span></td><td>{t.scope}</td><td className="nowrap">{t.expires_at.slice(0, 10)}</td>
              <td className="nowrap">{t.last_used_at ? `${fmtDate(t.last_used_at)}${t.last_used_ip ? ` from ${t.last_used_ip}` : ""}` : "Never"}</td>
              <td><Chip v={st} tone={st === "Active" ? "ok" : undefined} /></td>
              <td>{st === "Active" && <form action={apiTokenAction}><Back to="/account#api" /><Hidden name="op" value="revoke" /><Hidden name="token_id" value={t.id} /><button className="sm danger" aria-label={`Revoke token ${t.name}`}>Revoke</button></form>}</td>
            </tr>
          ); })}</tbody>
        </table></div>
      )}
      {s.enabled && (
        <form action={apiTokenAction} className="row" style={{ marginTop: 10 }}>
          <Back to="/account#api" /><Hidden name="op" value="create" />
          <label className="f">Name<input name="name" required maxLength={100} placeholder="e.g. ACAS weekly import" /></label>
          <label className="f">Scope<KeyedSelect name="scope" defaultValue="read"><option value="read">Read</option><option value="import">Read and import</option><option value="calendar">Calendar feed only</option></KeyedSelect></label>
          <label className="f">Lasts (days)<input type="number" name="days" min={1} max={s.maxDays} defaultValue={Math.min(90, s.maxDays)} required /></label>
          <button className="auto pri" style={{ marginBottom: 10 }}>Create token</button>
        </form>
      )}
    </div>
  );
}
