import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DATA_DIR, all, get, getSetting, run, setSetting, tx } from "./db";
import { chainAnchor } from "./audit-chain";
import { audit, type User } from "./auth";
import { runDue } from "./reminder-core";
import { verifyChain, type ChainRow } from "./audit-chain-core";
import { syslogConfig, syslogCursor } from "./syslog";
import { archiveCut, archiveInfo, archiveFileName, checkArchive, cutoffFor, FORMAT, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS, type AuditDoc } from "./audit-archive-core";
export * from "./audit-archive-core";

export const DEFAULT_ARCHIVE_DIR = path.join(DATA_DIR, "audit-archive");
const COLS = "id, at, user_id, username, system_id, action, entity, entity_id, details, prev_hash, hash";
const MAX_PER_RUN = 250_000;

export function retentionSettings() {
  const d = Number(getSetting("audit_retention_days"));
  return {
    days: Number.isInteger(d) && d >= RETENTION_MIN_DAYS && d <= RETENTION_MAX_DAYS ? d : null,
    dir: getSetting("audit_archive_dir") || DEFAULT_ARCHIVE_DIR,
    lastRun: getSetting("audit_archive_last_run") || null,
    lastResult: getSetting("audit_archive_result") || null,
  };
}

export type ArchiveRow = { id: number; created_at: string; file: string; sha256: string; from_id: number; to_id: number; entries: number; first_at: string; last_at: string; anchor: string; last_hash: string | null; trigger: string };
export const listArchives = () => all<ArchiveRow>("SELECT * FROM audit_archives ORDER BY id DESC");
export const archiveById = (id: number) => get<ArchiveRow>("SELECT * FROM audit_archives WHERE id = ?", id);

/** Entries older than the retention period that may be archived now (never ones still waiting for the SIEM). */
export function archivePlan(now = new Date()) {
  const cfg = retentionSettings();
  if (!cfg.days) return null;
  const cutoff = cutoffFor(now, cfg.days);
  const sys = syslogConfig();
  const limit = sys.enabled ? syslogCursor() : null;
  const rows = all<{ id: number; at: string }>("SELECT id, at FROM audit_log WHERE at < ? ORDER BY id LIMIT ?", cutoff, MAX_PER_RUN + 1);
  const cut = archiveCut(rows, cutoff, limit);
  const heldBySiem = limit != null && rows.some((r) => r.id > limit);
  return { cutoff, cut, count: cut == null ? 0 : rows.filter((r) => r.id <= cut).length, heldBySiem };
}

/**
 * Move entries older than the retention period into a compressed archive file, then remove them from the database.
 * Order of work: verify the live chain (a broken chain is evidence and is never archived away), write the archive,
 * read it back and check it, and only then delete — in one transaction that also records the archive and the new anchor.
 */
export function runArchive(trigger: "Scheduled" | "Manual", actor: User | null): string {
  const cfg = retentionSettings();
  try {
    if (!cfg.days) throw new Error("Audit retention is set to keep everything.");
    const anchor = chainAnchor();
    const live = verifyChain(all<ChainRow>(`SELECT ${COLS} FROM audit_log ORDER BY id`), anchor);
    if (!live.ok) throw new Error(`The audit chain is broken at entry ${live.firstBad!.id} (${live.firstBad!.reason}) Nothing was archived; investigate first.`);
    const plan = archivePlan()!;
    if (plan.cut == null) {
      const r = `OK Nothing older than ${cfg.days} days${plan.heldBySiem ? " that the SIEM has received" : ""}.`;
      setSetting("audit_archive_result", r);
      return r.slice(3);
    }
    const entries = all<ChainRow>(`SELECT ${COLS} FROM audit_log WHERE id <= ? ORDER BY id`, plan.cut);
    const info = archiveInfo(entries, anchor);
    const doc: AuditDoc = {
      format: FORMAT, version: 1, ...(getSetting("classification_banner") ? { marking: getSetting("classification_banner") } : {}), kind: "archive", created_at: new Date().toISOString(), created_by: actor?.username ?? "system",
      anchor, archive: info, entries,
    };
    fs.mkdirSync(cfg.dir, { recursive: true });
    const file = path.join(cfg.dir, archiveFileName(info));
    if (fs.existsSync(file)) throw new Error(`${file} already exists; it was not overwritten.`);
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(doc)), { level: 9 });
    const tmp = `${file}.partial`;
    fs.writeFileSync(tmp, gz, { flag: "wx" });
    const back = fs.readFileSync(tmp);
    const problem = checkArchive(JSON.parse(zlib.gunzipSync(back).toString("utf8")) as AuditDoc);
    if (problem || !back.equals(gz)) { fs.rmSync(tmp, { force: true }); throw new Error(`The archive did not read back correctly: ${problem ?? "contents differ"}.`); }
    fs.renameSync(tmp, file);
    const sha256 = crypto.createHash("sha256").update(gz).digest("hex");
    tx(() => {
      run("INSERT INTO audit_archives(file, sha256, from_id, to_id, entries, first_at, last_at, anchor, last_hash, trigger) VALUES (?,?,?,?,?,?,?,?,?,?)",
        file, sha256, info.from_id, info.to_id, info.entries, info.first_at, info.last_at, info.anchor, info.last_hash, trigger);
      run("DELETE FROM audit_log WHERE id <= ?", info.to_id);
      if (info.last_hash) setSetting("audit_chain_anchor", info.last_hash);
    });
    const r = `OK Archived ${info.entries} entr${info.entries === 1 ? "y" : "ies"} (${info.from_id}–${info.to_id}, ${info.first_at.slice(0, 10)} to ${info.last_at.slice(0, 10)}) to ${path.basename(file)}.`;
    setSetting("audit_archive_result", r);
    audit(actor, `Archived audit log entries (${trigger.toLowerCase()})`, { details: { file, sha256, from_id: info.from_id, to_id: info.to_id, entries: info.entries, retention_days: cfg.days, anchor: info.anchor, last_hash: info.last_hash } });
    return r.slice(3);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    setSetting("audit_archive_result", `FAILED ${m}`);
    audit(actor, `Audit log archiving failed (${trigger.toLowerCase()})`, { details: { error: m } });
    throw e;
  }
}

/** The archive's bytes, checked against the SHA-256 recorded when it was written. */
export function readArchive(a: ArchiveRow) {
  if (!fs.existsSync(a.file)) return { data: null, ok: false, problem: "The archive file is missing from the server." };
  const data = fs.readFileSync(a.file);
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  return { data, ok: sha === a.sha256, problem: sha === a.sha256 ? null : `SHA-256 is ${sha}, not the ${a.sha256} recorded when it was written.` };
}

/* ---------- scheduler: once a day after 01:00 server time ---------- */

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function tick() {
  try {
    const cfg = retentionSettings();
    if (!cfg.days) return;
    const now = new Date();
    if (!runDue("Daily", 1, now, cfg.lastRun)) return;
    const day = localDay(now);
    run("INSERT INTO settings(key, value) VALUES ('audit_archive_last_run', '') ON CONFLICT DO NOTHING");
    if (!Number(run("UPDATE settings SET value = ? WHERE key = 'audit_archive_last_run' AND value <> ?", day, day).changes)) return;
    runArchive("Scheduled", null);
  } catch (e) {
    console.error("[audit-archive]", e instanceof Error ? e.message : e);
  }
}

type G = typeof globalThis & { __rmfAuditArchiveTimer?: NodeJS.Timeout };
export function ensureAuditArchiver() {
  const g = globalThis as G;
  if (g.__rmfAuditArchiveTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfAuditArchiveTimer = setInterval(tick, 30 * 60_000);
  g.__rmfAuditArchiveTimer.unref?.();
  setTimeout(tick, 60_000).unref?.();
}
