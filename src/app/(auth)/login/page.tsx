import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { get, getSetting } from "@/lib/db";
import { Flash } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (!get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/setup");
  const sp = await searchParams;
  return (
    <div className="auth">
      <div className="card">
        <h1>RMF Tracker</h1>
        <p className="mut">{getSetting("org_name")}</p>
        <div className="legal">
          You are accessing an information system that may contain security-sensitive information. Use is limited to authorized users and is subject to monitoring and audit. Unauthorized use may result in disciplinary action and civil or criminal penalties. (AC-8)
        </div>
        <Flash sp={sp} />
        <form action={loginAction}>
          <label className="f">Username<input name="username" autoComplete="username" required autoFocus /></label>
          <label className="f">Password<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="pri" style={{ width: "100%" }}>I agree — sign in</button>
        </form>
      </div>
    </div>
  );
}
