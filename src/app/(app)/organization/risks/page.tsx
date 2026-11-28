import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { RiskRegister } from "@/components/RiskRegister";
import { Flash } from "@/components/ui";

export const metadata = { title: "Organization risk register" };

export default async function OrgRisks({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  return (
    <>
      <div className="head"><div><h1>Organization risk register</h1><div className="sub">Organization-wide risks (RMF task P-3; PM-9, PM-28). Kept by administrators acting for the risk executive function. <Link href="/organization">← Organization</Link></div></div></div>
      <Flash sp={sp} />
      <RiskRegister systemId={0} back="/organization/risks" canEdit={!!u.is_admin} canAccept={!!u.is_admin} acceptLabel="Risk executive acceptance (PM-9)" />
    </>
  );
}
