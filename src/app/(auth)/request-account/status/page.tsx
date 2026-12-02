import Link from "next/link";
import { cookies } from "next/headers";
import { get } from "@/lib/db";
import { accountStatusAction } from "@/app/actions";
import { Flash } from "@/components/ui";

export const metadata = { title: "Account request status" };
export const dynamic = "force-dynamic";

/** Where an account request stands, shown for the reference kept in a short-lived cookie once the requester proves it's theirs. */
export default async function RequestStatus({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const ref = (await cookies()).get("ramp_acct_req")?.value ?? "";
  const r = ref ? get<{ ref: string; username: string; status: string; note: string; created_at: string; decided_at: string | null }>(
    "SELECT ref, username, status, note, created_at, decided_at FROM account_requests WHERE ref = ?", ref) : null;
  return (
    <main className="auth" style={{ maxWidth: 560 }}>
      <div className="card">
        <h1>Account request</h1>
        <Flash sp={sp} />
        {r ? <>
          {sp.sent && <p><b>Your request is in.</b> Keep this reference code to check on it:</p>}
          <p style={{ fontSize: 22, letterSpacing: 2 }} className="mono">{r.ref}</p>
          <p>Username <b>{r.username}</b> · requested {r.created_at.slice(0, 16)} UTC</p>
          {r.status === "Pending" && <p>An administrator hasn&apos;t decided yet. When they approve it, sign in with the username and password you chose.</p>}
          {r.status === "Approved" && <p><b>Approved{r.decided_at ? ` ${r.decided_at.slice(0, 10)}` : ""}.</b> <Link href="/login">Sign in</Link> with the username and password you chose, then use Request access for roles on systems.</p>}
          {r.status === "Denied" && <p><b>Denied{r.decided_at ? ` ${r.decided_at.slice(0, 10)}` : ""}.</b> {r.note}</p>}
        </> : <>
          <p>Enter the reference code you were given and your username.</p>
          <form action={accountStatusAction}>
            <div className="row">
              <label className="f">Reference code<input name="ref" required placeholder="ABCDE-FGHJK" autoComplete="off" /></label>
              <label className="f">Username<input name="username" required autoComplete="username" /></label>
            </div>
            <button className="pri">Check</button>
          </form>
        </>}
        <p className="small" style={{ marginTop: 12 }}><Link href="/login">Back to sign in</Link></p>
      </div>
    </main>
  );
}
