import Link from "next/link";
import { requireAdminPage, audit } from "@/lib/auth";
import { verifyAuditChain, chainStart, chainHead } from "@/lib/audit-chain";
import path from "node:path";
import { q as db } from "@/lib/db";
import { likePattern } from "@/lib/search-core";
import { retentionSettings, listArchives, archivePlan, DEFAULT_ARCHIVE_DIR, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS } from "@/lib/audit-archive";
import { saveAuditRetention, archiveAuditNow } from "@/app/actions";
import { Back, Chip, Flash } from "@/components/ui";

import { AUDIT_PAGE, pageStart, pageOf, pageHref } from "@/lib/audit-page-core";
export const metadata = { title: "Audit log" };

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireAdminPage();
  const sp = await searchParams;
  const start = chainStart();
  const check = sp.verify === "1" ? verifyAuditChain() : null;
  if (check) audit(u, "Verified audit log chain", { details: { ok: check.ok, checked: check.checked, unsealed: check.unsealed, head: check.head, first_bad: check.firstBad } });
  const head = chainHead();
  const ret = retentionSettings();
  const archives = listArchives();
  const plan = archivePlan();
  const back = "/admin/audit";
  const q = (sp.q ?? "").trim();
  const before = pageStart(sp.before);
  const conds = [...(q ? ["(a.action LIKE ? ESCAPE '\\' OR a.username LIKE ? ESCAPE '\\' OR a.details LIKE ? ESCAPE '\\')"] : []), ...(before ? ["a.id < ?"] : [])];
  const { rows, older } = pageOf(await db.all<{ id: number; at: string; username: string; system_id: number | null; system: string | null; action: string; entity: string | null; entity_id: string | null; details: string | null }>(
    `SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""} ORDER BY a.id DESC LIMIT ${AUDIT_PAGE + 1}`,
    ...(q ? [likePattern(q), likePattern(q), likePattern(q)] : []), ...(before ? [before] : [])));
  const pager = (rows.length > 0 || before) && (
    <nav className="row small" aria-label="Audit log pages" style={{ gap: 12, padding: "8px 16px" }}>
      <span className="mut">{rows.length ? `Entries ${rows[0].id} to ${rows[rows.length - 1].id}` : "No entries"}{q ? ` matching "${q}"` : ""}</span>
      {before > 0 && <Link href={pageHref(back, q, null)}>Newest</Link>}
      {older && <Link href={pageHref(back, q, older)}>Older entries</Link>}
    </nav>
  );
  return (
    <>
      <div className="head"><div><h1>Audit log</h1><div className="sub">All security-relevant events, newest first (AU-2, AU-3, AU-12)</div></div>
        <div className="actions"><Link className="btn auto" href="/admin/audit/review">Review audit records (AU-6)</Link></div></div>
      <Flash sp={sp} />
      <div className="card">
        <h2>Integrity (AU-9)</h2>
        <p className="small">Each entry carries a SHA-256 hash of its contents and of the entry before it, so an entry edited, deleted or inserted outside the app breaks the chain from that point. Record the head hash somewhere else (an assessment record, a ticket) to prove later that nothing was removed from the end.</p>
        <div className="small">Chain started: {start ? <>{start.at.slice(0, 19).replace("T", " ")} UTC{start.sealed_existing ? `, sealing ${start.sealed_existing} earlier entries as they stood then` : ""}</> : "—"}</div>
        {archives.length > 0 && <div className="small">Oldest entry in the database: links to the end of archive {archives[0].id} (entries up to {archives[0].to_id}). Verifying here starts from that link; use <span className="mono">pnpm verify-audit</span> with the archives to check the whole history.</div>}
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
      <div className="card">
        <h2>Retention (AU-11)</h2>
        <p className="small">Keeps the audit log in the database for a set period. Each day after 01:00 server time, older entries are written to a compressed archive file, read back and checked, and only then removed from the database. The chain continues across the cut, so the archives and the live log verify together. Entries are never archived while the chain is broken, or before the SIEM has received them when audit forwarding is on. Check your records schedule (for example NARA GRS 3.2) before choosing a period.</p>
        <form action={saveAuditRetention}>
          <Back to={back} />
          <label className="chk"><input type="checkbox" name="audit_keep_all" defaultChecked={!ret.days} /> <span>Keep everything in the database (no archiving)</span></label>
          <div className="grid g3" style={{ gap: 10 }}>
            <label className="f">Keep in the database for (days)<input name="audit_retention_days" type="number" min={RETENTION_MIN_DAYS} max={RETENTION_MAX_DAYS} defaultValue={ret.days ?? 365} /></label>
            <label className="f">Archive folder on the server<input name="audit_archive_dir" defaultValue={ret.dir === DEFAULT_ARCHIVE_DIR ? "" : ret.dir} placeholder={DEFAULT_ARCHIVE_DIR} /></label>
          </div>
          <p className="small mut">The default folder is inside the data folder, so backups include it. A folder elsewhere must be backed up separately. Archives hold the full audit trail: protect them like the audit log.</p>
          <button className="sm">Save retention settings</button>
        </form>
        {ret.days && plan && (
          <div className="actions" style={{ marginTop: 10 }}>
            <span className="small">{plan.count ? `${plan.count} entr${plan.count === 1 ? "y is" : "ies are"} older than ${ret.days} days.` : `Nothing is older than ${ret.days} days${plan.heldBySiem ? " that the SIEM has received" : ""}.`}</span>
            {plan.count > 0 && <form action={archiveAuditNow}><Back to={back} /><button className="sm">Archive them now</button></form>}
          </div>
        )}
        {ret.lastResult && <p className="small">Last run: <Chip v={ret.lastResult.startsWith("OK") ? "OK" : "Failed"} tone={ret.lastResult.startsWith("OK") ? "ok" : "bad"} /> {ret.lastResult.replace(/^(OK|FAILED) /, "")}</p>}
        {archives.length > 0 && (
          <table className="small"><thead><tr><th scope="col">Archive</th><th scope="col">Entries</th><th scope="col">Covers (UTC)</th><th scope="col">Written</th><th scope="col">SHA-256</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{archives.map((a) => (
              <tr key={a.id}><td className="mono">{path.basename(a.file)}</td><td className="num">{a.from_id}–{a.to_id} ({a.entries})</td><td className="nowrap">{a.first_at.slice(0, 10)} to {a.last_at.slice(0, 10)}</td><td className="nowrap">{a.created_at.slice(0, 16)} {a.trigger}</td><td className="mono" title={a.sha256}>{a.sha256.slice(0, 16)}…</td><td><a href={`/api/admin/audit/archive?id=${a.id}`}>Download</a></td></tr>
            ))}</tbody></table>
        )}
      </div>
      <form className="card row" method="get"><label className="f">Filter<input name="q" defaultValue={q} placeholder="action, user or detail" /></label><button className="auto" style={{ marginBottom: 10 }}>Filter</button></form>
      <div className="card tight">{pager}<div className="tw"><table>
        <thead><tr><th scope="col">When (UTC)</th><th scope="col">User</th><th scope="col">System</th><th scope="col">Action</th><th scope="col">Object</th><th scope="col">Details</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td className="small nowrap">{r.at}</td><td>{r.username}</td><td className="small">{r.system_id ? <Link href={`/systems/${r.system_id}`}>{r.system}</Link> : "—"}</td><td>{r.action}</td><td className="small mono">{r.entity}{r.entity_id ? ` ${r.entity_id}` : ""}</td><td className="small mono" style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{r.details}</td></tr>
        ))}</tbody>
      </table></div>{pager}</div>
    </>
  );
}
