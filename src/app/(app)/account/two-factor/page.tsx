// Setting up two-factor sign-in from the Account page, and showing new recovery codes once.
import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth";
import { currentChallenge, issuer } from "@/lib/mfa";
import { accountMfaVerify, accountMfaDone } from "@/app/actions";
import { RecoveryCodes, TwoFactorSetup } from "@/components/TwoFactor";
import { Flash } from "@/components/ui";
import Link from "next/link";

export const metadata = { title: "Two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireSignedIn();
  const sp = await searchParams;
  const ch = await currentChallenge();
  if (!ch || ch.user.id !== u.id || (ch.kind !== "account" && !(ch.kind === "codes" && ch.via === "account"))) redirect("/account");
  return (
    <>
      <div className="head"><div><h1>Two-factor sign-in</h1><div className="sub"><Link href="/account">Account</Link> · {u.display_name} ({u.username})</div></div></div>
      <Flash sp={sp} />
      <div className="card" style={{ maxWidth: 560 }}>
        {ch.kind === "account" && ch.setupSecret && <TwoFactorSetup issuer={issuer()} account={u.username} secret={ch.setupSecret} action={accountMfaVerify} back="/account/two-factor" />}
        {ch.kind === "codes" && ch.codes && <RecoveryCodes codes={ch.codes} action={accountMfaDone} back="/account" label="I've saved them. Done" />}
      </div>
    </>
  );
}
