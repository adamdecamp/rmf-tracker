// The second step of a password or directory sign-in for an account with two-factor sign-in on (or required).
import { redirect } from "next/navigation";
import { currentChallenge, issuer } from "@/lib/mfa";
import { mfaVerifyAction, mfaSetupDoneAction, mfaCancelAction } from "@/app/actions";
import { CodeField, RecoveryCodes, TwoFactorSetup } from "@/components/TwoFactor";
import { Flash } from "@/components/ui";

export const metadata = { title: "Two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function Verify({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const ch = await currentChallenge();
  if (!ch || ch.kind === "account" || (ch.kind === "codes" && !/-signin$/.test(String(ch.via)))) redirect("/login?err=" + encodeURIComponent("That sign-in step has ended. Sign in again."));
  return (
    <main className="auth">
      <div className="card">
        {ch.kind === "sign-in" && (
          <>
            <h1>Enter your code</h1>
            <p className="small mut">Signing in as <b>{ch.user.username}</b>. Open your authenticator app and type the six-digit code for {issuer()}.</p>
            <Flash sp={sp} />
            <form action={mfaVerifyAction}>
              <CodeField recovery />
              <button className="pri" style={{ width: "100%" }}>Sign in</button>
            </form>
            <p className="small mut" style={{ marginTop: 12 }}>Lost your phone? Type one of your recovery codes in the same box. If you have none left, ask an administrator to reset your two-factor sign-in.</p>
          </>
        )}
        {ch.kind === "setup" && ch.setupSecret && (
          <>
            <h1>Set up two-factor sign-in</h1>
            <p className="small">Your administrator requires a code from an authenticator app as well as your password for <b>{ch.user.username}</b> (IA-2(1)). It takes a minute, once.</p>
            <Flash sp={sp} />
            <TwoFactorSetup issuer={issuer()} account={ch.user.username} secret={ch.setupSecret} action={mfaVerifyAction} />
          </>
        )}
        {ch.kind === "codes" && ch.codes && (
          <>
            <h1>Two-factor sign-in is on</h1>
            <RecoveryCodes codes={ch.codes} action={mfaSetupDoneAction} label="I've saved them. Continue" />
          </>
        )}
        <form action={mfaCancelAction} style={{ marginTop: 14, textAlign: "center" }}>
          <button className="sm">Cancel and go back to sign-in</button>
        </form>
      </div>
    </main>
  );
}
