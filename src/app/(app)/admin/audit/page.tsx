import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { all } from "@/lib/db";

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const rows = all<{ id: number; at: string; username: string; system_id: number | null; system: string | null; action: string; entity: string | null; entity_id: string | null; details: string | null }>(
    `SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id ${q ? "WHERE a.action LIKE ? OR a.username LIKE ? OR a.details LIKE ?" : ""} ORDER BY a.id DESC LIMIT 2000`,
    ...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []));
  return (
    <>
      <div className="head"><div><h1>Audit log</h1><div className="sub">All security-relevant events, newest first (AU-2, AU-3, AU-12)</div></div></div>
      <form className="card row" method="get"><label className="f">Filter<input name="q" defaultValue={q} placeholder="action, user or detail" /></label><button className="auto" style={{ marginBottom: 10 }}>Filter</button></form>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th>When (UTC)</th><th>User</th><th>System</th><th>Action</th><th>Object</th><th>Details</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td className="small nowrap">{r.at}</td><td>{r.username}</td><td className="small">{r.system_id ? <Link href={`/systems/${r.system_id}`}>{r.system}</Link> : "—"}</td><td>{r.action}</td><td className="small mono">{r.entity}{r.entity_id ? ` ${r.entity_id}` : ""}</td><td className="small mono" style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{r.details}</td></tr>
        ))}</tbody>
      </table></div></div>
    </>
  );
}
