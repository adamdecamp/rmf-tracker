import { redirect } from "next/navigation";
import { setupAction } from "@/app/actions";
import { get } from "@/lib/db";
import { DOD_BANNER, GENERIC_BANNER } from "@/lib/login-notice-core";
import { Flash } from "@/components/ui";
import { ModuleChecklist } from "@/components/ModuleChecklist";
import { MODULE_IDS } from "@/lib/modules-core";

export const metadata = { title: "Initial setup" };

export const dynamic = "force-dynamic";

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 14 }}>
    <legend style={{ fontWeight: 700 }}>Step {n} of 4: {title}</legend>
    {children}
  </fieldset>
);

/**
 * First launch: the installation has no accounts yet, so every page leads here until the first administrator exists. The
 * choices are the ones needed before anyone signs in; everything else is under Administration later.
 */
export default async function Setup({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/login");
  const sp = await searchParams;
  return (
    <main className="auth" style={{ maxWidth: 680 }}>
      <div className="card">
        <h1>Set up RAMP</h1>
        <p className="mut">This installation has no accounts yet. Answer four questions to create the first administrator; you can change every answer later under Administration → Settings.</p>
        <Flash sp={sp} />
        <form action={setupAction}>
          <Step n={1} title="Your organization">
            <label className="f">Organization name<input name="org_name" placeholder="e.g. Program Office" /></label>
            <label className="f">Classification or handling banner (optional)<input name="classification_banner" placeholder="e.g. CUI" /></label>
            <p className="small mut" style={{ margin: 0 }}>Shown on every page and on exports. Leave it blank if the data needs no marking.</p>
          </Step>
          <Step n={2} title="Network environment">
            <label className="chk"><input type="radio" name="network_mode" value="airgapped" defaultChecked /> <span><b>Air-gapped / disconnected.</b> No outbound connections. The bundled catalogs, baselines, Zero Trust and FedRAMP data are used; updates are imported as files.</span></label>
            <label className="chk"><input type="radio" name="network_mode" value="connected" /> <span><b>Connected.</b> Administrators may also fetch updates (NIST catalogs, CISA KEV, FedRAMP Marketplace) from hosts they allow. Everything else still runs locally.</span></label>
          </Step>
          <Step n={3} title="Sign-in notice (AC-8)">
            <label className="chk"><input type="radio" name="login_banner_mode" value="generic" defaultChecked /> <span><b>General notice.</b> <span className="small mut">{GENERIC_BANNER.slice(0, 120)}…</span></span></label>
            <label className="chk"><input type="radio" name="login_banner_mode" value="dod" /> <span><b>DoD Notice and Consent Banner</b> (for DoD systems). <span className="small mut">{DOD_BANNER.slice(0, 90)}…</span></span></label>
            <p className="small mut" style={{ margin: 0 }}>Everyone agrees to it at sign-in. Custom text can be set later.</p>
          </Step>
          <Step n={4} title="Modules">
            <input type="hidden" name="modules_shown" value="1" />
            <p className="small mut" style={{ marginTop: 0 }}>Keep the parts your organization uses; the rest stay out of menus and reminders. The RMF core is always on. You can change this later under Settings.</p>
            <ModuleChecklist on={new Set(MODULE_IDS)} />
          </Step>
          <Step n={5} title="The first administrator">
            <div className="row">
              <label className="f">Username<input name="username" required autoComplete="username" pattern="[A-Za-z0-9._\-]{3,64}" title="3 to 64 letters, digits, dots, dashes or underscores" /></label>
              <label className="f">Your name<input name="display_name" autoComplete="name" /></label>
            </div>
            <label className="f">Email (optional)<input name="email" type="email" autoComplete="email" /></label>
            <div className="row">
              <label className="f">Password<input name="password" type="password" required minLength={15} autoComplete="new-password" /></label>
              <label className="f">Confirm<input name="confirm" type="password" required minLength={15} autoComplete="new-password" /></label>
            </div>
            <p className="small mut">At least 15 characters.</p>
            <label className="chk"><input type="checkbox" name="account_requests" defaultChecked /> <span>Let people request an account from the sign-in page. An administrator approves each request before the account exists.</span></label>
          </Step>
          <button className="pri" style={{ width: "100%" }}>Create the administrator and finish setup</button>
        </form>
      </div>
    </main>
  );
}
