import { cookies } from "next/headers";
import { myTokens, apiSettings } from "@/lib/api";
import type { User } from "@/lib/auth";
import { apiTokenAction } from "@/app/actions";
import { Back, Chip, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

const state = (t: { revoked_at: string | null; expires_at: string }) => (t.revoked_at ? "Revoked" : t.expires_at <= new Date().toISOString().slice(0, 19).replace("T", " ") ? "Expired" : "Active");

/** Personal access tokens for scripts and integrations (account page). */
export async function ApiTokens({ u }: { u: User }) {
  const s = apiSettings();
  const mine = myTokens(u);
  if (!s.enabled && !mine.length) return null;
  const fresh = (await cookies()).get("rmf_new_token")?.value;
  return (
    <div className="card" id="api">
      <h2>API tokens</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        For scripts and integrations, such as pushing weekly ACAS scans. A token acts as you, with your roles; send it as <span className="mono">Authorization: Bearer rmft_…</span>.
        Read tokens list systems, POA&amp;M items and control status; import tokens can also import scans and STIG checklists. {!s.enabled && <b>API access is currently turned off by your administrator.</b>}
      </p>
      {fresh && (
        <div className="note" role="alert">
          <b>Your new token.</b> Copy it now: it won&apos;t be shown again, and only a fingerprint of it is stored.
          <div className="mono" style={{ wordBreak: "break-all", margin: "6px 0", userSelect: "all" }}>{fresh}</div>
          <form action={apiTokenAction}><Back to="/account#api" /><Hidden name="op" value="copied" /><button className="sm">Done, I&apos;ve copied it</button></form>
        </div>
      )}
      {mine.length > 0 && (
        <table className="small">
          <thead><tr><th scope="col">Name</th><th scope="col">Scope</th><th scope="col">Expires</th><th scope="col">Last used</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{mine.map((t) => { const st = state(t); return (
            <tr key={t.id} className={st === "Active" ? undefined : "dim"}>
              <td>{t.name} <span className="mono mut">{t.prefix}…</span></td><td>{t.scope}</td><td className="nowrap">{t.expires_at.slice(0, 10)}</td>
              <td className="nowrap">{t.last_used_at ? `${fmtDate(t.last_used_at)}${t.last_used_ip ? ` from ${t.last_used_ip}` : ""}` : "Never"}</td>
              <td><Chip v={st} tone={st === "Active" ? "ok" : undefined} /></td>
              <td>{st === "Active" && <form action={apiTokenAction}><Back to="/account#api" /><Hidden name="op" value="revoke" /><Hidden name="token_id" value={t.id} /><button className="sm danger" aria-label={`Revoke token ${t.name}`}>Revoke</button></form>}</td>
            </tr>
          ); })}</tbody>
        </table>
      )}
      {s.enabled && (
        <form action={apiTokenAction} className="row" style={{ marginTop: 10 }}>
          <Back to="/account#api" /><Hidden name="op" value="create" />
          <label className="f">Name<input name="name" required maxLength={100} placeholder="e.g. ACAS weekly import" /></label>
          <label className="f">Scope<KeyedSelect name="scope" defaultValue="read"><option value="read">Read</option><option value="import">Read and import</option></KeyedSelect></label>
          <label className="f">Lasts (days)<input type="number" name="days" min={1} max={s.maxDays} defaultValue={Math.min(90, s.maxDays)} required /></label>
          <button className="auto pri" style={{ marginBottom: 10 }}>Create token</button>
        </form>
      )}
    </div>
  );
}
