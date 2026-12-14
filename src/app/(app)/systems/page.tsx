import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { portfolio } from "@/lib/portfolio";
import { enabledModules } from "@/lib/modules";
import { SystemsTable } from "@/components/SystemsTable";

export const metadata = { title: "Systems" };

export default async function Systems() {
  const u = await requireUser();
  const rows = portfolio(u);
  const live = rows.filter((r) => !r.s.disposed_at).length;
  return (
    <>
      <div className="head">
        <div><h1>Systems</h1><div className="sub">The systems you can see: {live} in use{rows.length > live ? `, ${rows.length - live} decommissioned` : ""}</div></div>
        <div className="actions"><Link className="btn" href="/access">Request access to a system</Link><Link className="btn pri" href="/systems/new">Register a system</Link></div>
      </div>
      <div className="card tight">
        <SystemsTable rows={rows} isAdmin={!!u.is_admin} zt={enabledModules().has("zerotrust")} />
      </div>
    </>
  );
}
