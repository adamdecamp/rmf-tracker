import Link from "next/link";
import { requireAdminPage, audit } from "@/lib/auth";
import { verifyAuditChain, chainStart, chainHead } from "@/lib/audit-chain";
import { all } from "@/lib/db";

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireAdminPage();
  const sp = await searchParams;
  const start = chainStart();
  const check = sp.verify === "1" ? verifyAuditChain() : null;
  if (check) audit(u, "Verified audit log chain", { details: { ok: check.ok, checked: check.checked, unsealed: check.unsealed, head: check.head, first_bad: check.firstBad } });
  const head = chainHead();
  const q = (sp.q ?? "").trim();
  const rows = all<{ id: number; at: string; username: string; system_id: number | null; system: string | null; action: string; entity: string | null; entity_id: string | null; details: string | null }>(
    `SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id ${q ? "WHERE a.action LIKE ? OR a.username LIKE ? OR a.details LIKE ?" : ""} ORDER BY a.id DESC LIMIT 2000`,
    ...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []));
  return (
    <>
      <div className="head"><div><h1>Audit log</h1><div className="sub">All security-relevant events, newest first (AU-2, AU-3, AU-12)</div></div></div>
      <div className="card">
        <h2>Integrity (AU-9)</h2>
        <p className="small">Each entry carries a SHA-256 hash of its contents and of the entry before it, so an entry edited, deleted or inserted outside the app breaks the chain from that point. Record the head hash somewhere else (an assessment record, a ticket) to prove later that nothing was removed from the end.</p>
        <div className="small">Chain started: {start ? <>{start.at.slice(0, 19).replace("T", " ")} UTC{start.sealed_existing ? `, sealing ${start.sealed_existing} earlier entries as they stood then` : ""}</> : "—"}</div>
        <div className="small">Head: {head ? <>entry {head.id} <span className="mono" style={{ overflowWrap: "anywhere" }}>{head.hash}</span></> : "—"}</div>
        {check && (check.ok
          ? <div className="flash ok" role="status" style={{ marginTop: 8 }}>Chain intact: {check.checked} entries verified{check.unsealed ? `, ${check.unsealed} written before the chain started` : ""}. Head <span className="mono">{check.head?.slice(0, 16)}…</span></div>
          : <div className="flash err" role="alert" style={{ marginTop: 8 }}>Chain broken at entry {check.firstBad!.id}: {check.firstBad!.reason} {check.checked} entries before it verified.</div>)}
        <div className="row" style={{ marginTop: 10, gap: 8 }}>
          <Link className="btn pri" href="/admin/audit?verify=1">Verify chain</Link>
          <a className="btn" href="/api/admin/audit?format=json">Export JSON</a>
          <a className="btn" href="/api/admin/audit?format=csv">Export CSV</a>
        </div>
      </div>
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
