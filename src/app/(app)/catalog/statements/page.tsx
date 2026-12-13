import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { REVS, type Rev } from "@/lib/rev";
import { orgStatements, orgStatementCounts, excerpt } from "@/lib/statement-copy";
import { fmtDate } from "@/components/ui";

export const metadata = { title: "Standard implementation statements" };
export const dynamic = "force-dynamic";

/** The organization's standard implementation statements for SP 800-53 controls, which every system can start from. */
export default async function StandardStatements({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const rev: Rev = sp.rev === "rev4" ? "rev4" : "rev5";
  const rows = orgStatements(rev), counts = orgStatementCounts();
  return (
    <>
      <div className="head">
        <div><h1>Standard implementation statements</h1><div className="sub">Wording for the controls the organization implements one way everywhere. A system copies a statement on its Controls tab (Copy statements) or on a control&apos;s page, marked for review, and fits it to itself. <Link href={`/catalog?rev=${rev}`}>Catalog</Link></div></div>
        <div className="actions">{REVS.map((r) => <Link key={r.id} className={`btn sm ${rev === r.id ? "pri" : ""}`} href={`/catalog/statements?rev=${r.id}`}>{r.name} ({counts.get(r.id) ?? 0})</Link>)}</div>
      </div>
      <div className="card tight">
        {rows.length === 0 ? (
          <div className="empty">No standard statements for this revision yet. {u.is_admin ? <>Open a control in the <Link href={`/catalog?rev=${rev}`}>catalog</Link> and write its standard statement there.</> : "An administrator writes them on each control's page in the catalog."}</div>
        ) : (
          <div className="tx"><table>
            <thead><tr><th scope="col">Control</th><th scope="col">Standard statement</th><th scope="col">Where it comes from or when it applies</th><th scope="col">Last changed</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.control_id}>
                <td><Link href={`/catalog/${r.control_id}#standard`}><b className="mono">{r.label}</b> {r.title}</Link></td>
                <td className="small">{excerpt(r.statement, 320)}</td>
                <td className="small">{r.note}</td>
                <td className="small nowrap">{fmtDate(r.updated_at)}{r.updated_by && <div className="mut">{r.updated_by}</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
