import Link from "next/link";
import { redirect } from "next/navigation";
import { get, getSetting } from "@/lib/db";
import { accountRequestsOn, requestSystems } from "@/lib/account-requests";
import { rob } from "@/lib/access";
import { ROLES } from "@/lib/access-core";
import { roleName } from "@/lib/rmf";
import { accountRequestAction } from "@/app/actions";
import { Flash, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Request an account" };
export const dynamic = "force-dynamic";

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 14 }}>
    <legend style={{ fontWeight: 700 }}>Step {n} of 4: {title}</legend>
    {children}
  </fieldset>
);

/** A guided request for an account (AC-2): an administrator approves it before the account exists. */
export default async function RequestAccount({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (!get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/setup");
  const sp = await searchParams;
  const r = rob();
  if (!accountRequestsOn()) return (
    <main className="auth"><div className="card"><h1>Request an account</h1><p>Account requests are turned off here. Ask your administrator for an account.</p><p><Link href="/login">Back to sign in</Link></p></div></main>
  );
  const systems = requestSystems();
  return (
    <main className="auth" style={{ maxWidth: 680 }}>
      <div className="card">
        <h1>Request an account</h1>
        <p className="mut">{getSetting("org_name")} · An administrator reviews every request before an account is created (AC-2). It takes a few minutes to fill in.</p>
        <Flash sp={sp} />
        <form action={accountRequestAction}>
          <input type="hidden" name="rob_version" value={r.version} />
          <Step n={1} title="Who you are">
            <div className="row">
              <label className="f">Your name<input name="display_name" required autoComplete="name" /></label>
              <label className="f">Work email<input name="email" type="email" required autoComplete="email" /></label>
            </div>
            <div className="row">
              <label className="f">Organization or office<input name="organization" required autoComplete="organization" /></label>
              <label className="f">Supervisor (name and email)<input name="supervisor" required /></label>
            </div>
            <p className="small mut" style={{ margin: 0 }}>The administrator may confirm your request with your supervisor.</p>
          </Step>
          <Step n={2} title="Your sign-in">
            <label className="f">Username<input name="username" required autoComplete="username" pattern="[A-Za-z0-9._\-]{3,64}" title="3 to 64 letters, digits, dots, dashes or underscores" /></label>
            <div className="row">
              <label className="f">Password<input name="password" type="password" required minLength={15} autoComplete="new-password" /></label>
              <label className="f">Confirm password<input name="confirm" type="password" required minLength={15} autoComplete="new-password" /></label>
            </div>
            <p className="small mut" style={{ margin: 0 }}>At least 15 characters. You&apos;ll use this password once the account is approved; it&apos;s stored only as a hash.</p>
          </Step>
          <Step n={3} title="What you need">
            <label className="f">Why you need an account<textarea name="justification" required minLength={20} rows={3} placeholder="Your duties and the work you'll do here" /></label>
            <div className="row">
              <label className="f">System (optional)<KeyedSelect name="system_id" defaultValue=""><option value="">Not sure yet</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}{s.acronym ? ` (${s.acronym})` : ""}</option>)}</KeyedSelect></label>
              <label className="f">Role (optional)<KeyedSelect name="role" defaultValue=""><option value="">Not sure yet</option>{ROLES.map((x) => <option key={x} value={x}>{roleName(x)} ({x})</option>)}</KeyedSelect></label>
            </div>
            <p className="small mut" style={{ margin: 0 }}>This tells the administrator what you&apos;ll work on. Roles on systems are granted separately: after you sign in, ask for them under Request access, where your supervisor and the system&apos;s approver decide.</p>
          </Step>
          <Step n={4} title="Rules of behavior">
            <pre className="small" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", background: "var(--line2)", padding: 10, borderRadius: 6, maxHeight: 220, overflow: "auto" }} tabIndex={0} aria-label="Rules of behavior text">{r.text}</pre>
            <label className="chk"><input type="checkbox" name="rob_ack" required /> I have read and will follow the rules of behavior (version {r.version}).</label>
          </Step>
          <button className="pri" style={{ width: "100%" }}>Send the request</button>
        </form>
        <p className="small" style={{ marginTop: 12 }}><Link href="/request-account/status">Check on a request</Link> · <Link href="/login">Back to sign in</Link></p>
      </div>
    </main>
  );
}
