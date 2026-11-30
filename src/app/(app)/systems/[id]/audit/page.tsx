import { loadSystem } from "@/lib/page";
import Link from "next/link";
import { all } from "@/lib/db";
import { AUDIT_PAGE, pageStart, pageOf, pageHref } from "@/lib/audit-page-core";

export const metadata = { title: "History" };

export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const before = pageStart(sp.before), back = `/systems/${sys.id}/audit`;
  const { rows, older } = pageOf(all<{ id: number; at: string; username: string; action: string; entity: string | null; entity_id: string | null; details: string | null }>(
    `SELECT * FROM audit_log WHERE system_id = ?${before ? " AND id < ?" : ""} ORDER BY id DESC LIMIT ${AUDIT_PAGE + 1}`, sys.id, ...(before ? [before] : [])));
  const pager = (before > 0 || older) && (
    <nav className="row small" aria-label="History pages" style={{ gap: 12, padding: "8px 16px" }}>
      {before > 0 && <Link href={pageHref(back, "", null)}>Newest</Link>}
      {older && <Link href={pageHref(back, "", older)}>Older entries</Link>}
    </nav>
  );
  return (
    <div className="card tight">
      <h2>Change history (AU-2, AU-3)</h2>{pager}
      <div className="tw"><table>
        <thead><tr><th scope="col">When (UTC)</th><th scope="col">User</th><th scope="col">Action</th><th scope="col">Object</th><th scope="col">Details</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td className="small nowrap">{r.at}</td><td>{r.username}</td><td>{r.action}</td><td className="small mono">{r.entity}{r.entity_id ? ` ${r.entity_id}` : ""}</td><td className="small mono" style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{r.details}</td></tr>)}</tbody>
      </table></div>{pager}
    </div>
  );
}
