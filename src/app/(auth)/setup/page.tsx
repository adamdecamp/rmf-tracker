import { redirect } from "next/navigation";
import { setupAction } from "@/app/actions";
import { get } from "@/lib/db";
import { Flash } from "@/components/ui";

export const metadata = { title: "Initial setup" };

export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/login");
  const sp = await searchParams;
  return (
    <main className="auth" style={{ maxWidth: 560 }}>
      <div className="card">
        <h1>First-time setup</h1>
        <p className="mut">Create the first administrator and choose how this installation connects to the network.</p>
        <Flash sp={sp} />
        <form action={setupAction}>
          <label className="f">Organization name<input name="org_name" placeholder="e.g. Program Office" /></label>
          <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 14 }}>
            <legend className="small" style={{ fontWeight: 700 }}>Network environment</legend>
            <label className="chk"><input type="radio" name="network_mode" value="airgapped" defaultChecked /> <span><b>Air-gapped / disconnected.</b> No outbound connections. The bundled 800-53 Rev 5 catalog, baselines and Zero Trust data are used; updates are imported as files.</span></label>
            <label className="chk"><input type="radio" name="network_mode" value="connected" /> <span><b>Connected.</b> Administrators may also pull catalog updates directly from NIST (raw.githubusercontent.com). Everything else still runs locally.</span></label>
            <p className="small mut" style={{ margin: 0 }}>You can change this later under Administration → Settings.</p>
          </fieldset>
          <div className="row">
            <label className="f">Username<input name="username" required autoComplete="username" /></label>
            <label className="f">Display name<input name="display_name" /></label>
          </div>
          <label className="f">Email (optional)<input name="email" type="email" /></label>
          <div className="row">
            <label className="f">Password<input name="password" type="password" required minLength={15} autoComplete="new-password" /></label>
            <label className="f">Confirm<input name="confirm" type="password" required minLength={15} autoComplete="new-password" /></label>
          </div>
          <p className="small mut">At least 15 characters.</p>
          <button className="pri">Create administrator</button>
        </form>
      </div>
    </main>
  );
}
