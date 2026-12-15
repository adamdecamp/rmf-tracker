import { q } from "@/lib/db";
import { mfaPolicy } from "@/lib/mfa";
import { MFA_POLICIES, MFA_POLICY_LABEL, mfaRequiredFor } from "@/lib/totp-core";
import { saveMfaSettings } from "@/app/actions";
import { Back } from "@/components/ui";
import Link from "next/link";

/** Who must use two-factor sign-in for password and directory sign-ins (IA-2(1), IA-2(2)), and who has it on. */
export async function MfaSettings({ back }: { back: string }) {
  const p = mfaPolicy();
  const users = await q.all<{ is_admin: number; external_org: string | null; mfa_on: number }>("SELECT is_admin, external_org, (totp_enabled_at IS NOT NULL) AS mfa_on FROM users WHERE active = 1");
  const on = users.filter((u) => u.mfa_on).length;
  const missing = users.filter((u) => !u.mfa_on && mfaRequiredFor(p, u)).length;
  return (
    <form action={saveMfaSettings} className="card" id="two-factor">
      <Back to={back} />
      <h2>Two-factor sign-in (IA-2(1), IA-2(2))</h2>
      <p className="small">A password, or a directory password, can also need a six-digit code from an authenticator app. CAC/PIV and single sign-on are already multi-factor and are not asked. Each person sets it up from their Account page, or at their next sign-in when it is required. Five wrong codes lock the account like five wrong passwords.</p>
      <fieldset><legend className="small">Who must use it</legend>
        {MFA_POLICIES.map((k) => <label key={k} className="chk"><input type="radio" name="mfa_policy" value={k} defaultChecked={p === k} /> {MFA_POLICY_LABEL[k]}</label>)}
      </fieldset>
      <p className="small mut">{on} of {users.length} active account{users.length === 1 ? "" : "s"} {on === 1 ? "has" : "have"} it on.{missing ? ` ${missing} that must have it will set it up at their next password sign-in.` : ""} A person who loses their phone and recovery codes needs a reset under <Link href="/admin/users">Users</Link>.</p>
      <button className="sm">Save two-factor setting</button>
    </form>
  );
}
