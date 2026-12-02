// Timing of the audit log's reads once it holds a large organization's year (not run in CI):
//   node --experimental-strip-types --no-warnings --import ./tests/harness/register.mjs tests/perf/audit.perf.ts [entries]
// The entries are synthetic and unsealed (no hash chain), spread over 1,000 systems and 500 accounts.
import { all, get, run } from "../../src/lib/db.ts";
import { user } from "../integration/fixtures.ts";

const N = Number(process.argv[2] || 500_000);
const t = (label: string, f: () => unknown) => { const s = performance.now(); const r = f(); console.log(`${label.padEnd(52)} ${(performance.now() - s).toFixed(0).padStart(6)} ms${Array.isArray(r) ? `  (${r.length} rows)` : ""}`); };
const me = user(), quiet = user();
const s0 = performance.now();
run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
  INSERT INTO audit_log(at, user_id, username, system_id, action, entity, entity_id, details)
  SELECT datetime('now', '-' || ((? - i) / 1400) || ' days'), CASE WHEN i % 997 = 0 THEN ? ELSE i % 500 + 1000 END, 'perf' || (i % 500), CASE WHEN i % 5 = 0 THEN NULL ELSE i % 1000 + 1 END,
    CASE i % 9 WHEN 0 THEN 'Login' WHEN 1 THEN 'Updated control implementation' WHEN 2 THEN 'API: read posture targets' WHEN 3 THEN 'Viewed system' WHEN 4 THEN 'Login failed' ELSE 'Updated POA&M item' END,
    'poam', CAST(i AS TEXT), json_object('username', 'perf' || (i % 500), 'n', i) FROM n`, N, N, me.id);
console.log(`${N} audit entries in ${((performance.now() - s0) / 1000).toFixed(1)} s`);

const { pullsFromHere, lastPostureSent } = await import("../../src/lib/posture-report.ts");
const { archivePlan } = await import("../../src/lib/audit-archive.ts");
for (const pass of [1, 2]) {
  console.log(`-- pass ${pass}`);
  t("admin audit page, newest", () => all("SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id ORDER BY a.id DESC LIMIT 101"));
  t("admin audit page, search 'implementation'", () => all("SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id WHERE (a.action LIKE ? OR a.username LIKE ? OR a.details LIKE ?) ORDER BY a.id DESC LIMIT 101", "%implementation%", "%implementation%", "%implementation%"));
  t("admin audit page, search with no match", () => all("SELECT a.*, s.name system FROM audit_log a LEFT JOIN systems s ON s.id = a.system_id WHERE (a.action LIKE ? OR a.username LIKE ? OR a.details LIKE ?) ORDER BY a.id DESC LIMIT 101", "%zzqq%", "%zzqq%", "%zzqq%"));
  for (const [who, u] of [["active", me], ["rarely seen", quiet]] as const)
    t(`account page sign-ins (${who} account)`, () => all(`SELECT at, action, details FROM audit_log
     WHERE (user_id = ? AND (action LIKE 'Login%' OR action LIKE 'Session%' OR action = 'Logout'))
        OR (user_id IS NULL AND action = 'Login failed' AND json_extract(details, '$.username') = ? COLLATE NOCASE)
     ORDER BY id DESC LIMIT 15`, u.id, u.username));
  t("system audit page", () => all("SELECT * FROM audit_log WHERE system_id = ? ORDER BY id DESC LIMIT 101", 17));
  t("system page, recent activity", () => all("SELECT at, username, action FROM audit_log WHERE system_id = ? ORDER BY id DESC LIMIT 8", 17));
  t("pullsFromHere", () => pullsFromHere());
  t("lastPostureSent", () => lastPostureSent());
  t("audit write: previous hash", () => get("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1"));
  t("archivePlan (daily, with retention set)", () => { run("INSERT OR REPLACE INTO settings(key, value) VALUES ('audit_retention_days', '365')"); return archivePlan(); });
}
