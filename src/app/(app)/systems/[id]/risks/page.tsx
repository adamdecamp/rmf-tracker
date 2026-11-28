import { loadSystem } from "@/lib/page";
import { EDITOR_ROLES } from "@/lib/rmf";
import { RiskRegister } from "@/components/RiskRegister";
import { Flash } from "@/components/ui";

export const metadata = { title: "Risk register" };

export default async function Risks({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  return (
    <>
      <Flash sp={sp} />
      <p className="small mut">System risk register (RA-3; NIST SP 800-30 Rev. 1). The level of risk comes from likelihood and impact using Table I-2. Set a residual rating once a response is in place; the AO or AODR accepts risks whose response is Accept, for at most a year at a time.</p>
      <RiskRegister systemId={sys.id} back={`/systems/${sys.id}/risks`} canEdit={can([...EDITOR_ROLES, "SCA"])} canAccept={can(["AO", "AODR"])} acceptLabel="AO acceptance (PM-9)" />
    </>
  );
}
