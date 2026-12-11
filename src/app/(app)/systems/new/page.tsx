import { createSystem } from "@/app/actions";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { SYSTEM_ROLES, SYSTEM_TYPES, LIFECYCLES } from "@/lib/rmf";
import { REVS } from "@/lib/rev";
import { unitTree } from "@/lib/orgs";
import { CLASSIFICATIONS, NETWORKS, CLOUD_MODELS, CLOUD_LEVELS, OPERATORS } from "@/lib/registration-core";
import { RegisterSystemWizard } from "@/components/RegisterSystemWizard";
import { Flash } from "@/components/ui";
import { agencyOptions, agencyFrameworks, AGENCIES } from "@/lib/agencies-core";

export const metadata = { title: "Register a system" };

export default async function NewSystem({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const users = all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 ORDER BY display_name");
  return (
    <>
      <div className="head"><div><h1>Register a system</h1><div className="sub">Five short steps create the authorization boundary record and start the RMF Prepare step.</div></div></div>
      <Flash sp={sp} />
      <RegisterSystemWizard action={createSystem} o={{
        types: [...SYSTEM_TYPES], lifecycles: [...LIFECYCLES], roles: SYSTEM_ROLES.map((r) => ({ v: r.id, l: `${r.name} (${r.id})` })), revs: REVS.map((r) => ({ id: r.id, name: r.name, note: r.note })),
        classifications: [...CLASSIFICATIONS], networks: [...NETWORKS], cloudModels: [...CLOUD_MODELS], cloudLevels: [...CLOUD_LEVELS], operators: [...OPERATORS],
        units: u.is_admin ? unitTree().map((x) => ({ v: String(x.id), l: x.path })) : [], users: users.map((x) => ({ v: String(x.id), l: `${x.display_name} (${x.username})` })),
        canAssign: true,
        agencies: agencyOptions(), agencyFrameworks: Object.fromEntries(AGENCIES.map((a) => [a, agencyFrameworks(a).map((f) => f.title)])),
      }} />
      {!u.is_admin && <p className="small mut" style={{ maxWidth: 820 }}>You become the system&apos;s first role holder, in the role you choose on step 3.</p>}
    </>
  );
}
