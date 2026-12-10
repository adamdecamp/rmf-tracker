import { requireAssessor } from "@/lib/auth";
import { changePassword } from "@/app/actions";
import { Back, Flash } from "@/components/ui";

export const metadata = { title: "Password" };

export default async function AssessorAccount({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireAssessor();
  const sp = await searchParams;
  return (
    <>
      <div className="head"><div><h1>Password</h1><div className="sub">{u.display_name} ({u.username}) · {u.external_org}</div></div></div>
      <Flash sp={sp} />
      <form action={changePassword} className="card" style={{ maxWidth: 520 }}>
        <Back to="/c3pao/account" />
        <p className="small mut" style={{ marginTop: 0 }}>Change the password you were given when your account was created. Your other sessions end.</p>
        <label className="f">Current password<input name="current" type="password" autoComplete="current-password" required /></label>
        <label className="f">New password<input name="password" type="password" autoComplete="new-password" required /></label>
        <label className="f">Confirm new password<input name="confirm" type="password" autoComplete="new-password" required /></label>
        <button className="pri">Change password</button>
      </form>
    </>
  );
}
