// Verify the RMF Tracker audit log hash chain offline (AU-9), from an exported JSON file or a database file.
// Usage: pnpm verify-audit <audit_log_*.json | rmf.db> [--head <hash>]
//   Prints the result and the head hash; exits 1 if the chain is broken. A database is opened read-only.
//   --head: a head hash recorded earlier (for example in an assessment record). It must still be in the chain,
//   which proves no entry up to that point was removed from the end.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { verifyChain } = await import(pathToFileURL(path.join(root, "src", "lib", "audit-chain-core.ts")).href);

const args = process.argv.slice(2);
const hi = args.indexOf("--head");
const known = hi >= 0 ? (args[hi + 1] ?? "").toLowerCase() : null;
const src = args.find((a, i) => !a.startsWith("--") && (hi < 0 || i !== hi + 1));
if (!src || (hi >= 0 && !/^[0-9a-f]{64}$/.test(known))) { console.error("Usage: pnpm verify-audit <audit_log_*.json | rmf.db> [--head <64-hex hash>]"); process.exit(2); }
const file = path.resolve(src);
if (!fs.existsSync(file)) { console.error(`${file} does not exist.`); process.exit(2); }

let rows, claimed = null;
if (fs.readFileSync(file).subarray(0, 16).toString("latin1").startsWith("SQLite format 3")) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  rows = db.prepare("SELECT id, at, user_id, username, system_id, action, entity, entity_id, details, prev_hash, hash FROM audit_log ORDER BY id").all();
  db.close();
} else {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch { console.error("Not a JSON audit export or an SQLite database."); process.exit(2); }
  if (doc.format !== "rmf-tracker-audit-log" || !Array.isArray(doc.entries)) { console.error("Not an RMF Tracker audit log export."); process.exit(2); }
  rows = [...doc.entries].sort((a, b) => a.id - b.id);
  claimed = doc.verification?.head ?? null;
}

const r = verifyChain(rows);
console.log(`Entries: ${rows.length} (${r.checked} verified, ${r.unsealed} written before the chain started)`);
console.log(`Head hash: ${r.head ?? "none"}`);
if (claimed && r.ok && claimed !== r.head) { console.error(`BROKEN: the file says its head is ${claimed}, but the entries end at ${r.head}.`); process.exit(1); }
if (!r.ok) { console.error(`BROKEN at entry ${r.firstBad.id}: ${r.firstBad.reason}`); process.exit(1); }
if (known) {
  const at = rows.find((x) => x.hash === known);
  if (!at) { console.error(`BROKEN: the recorded head ${known} is not in the chain. Entries were removed from the end, or this is a different log.`); process.exit(1); }
  console.log(`Recorded head found at entry ${at.id}; ${rows.filter((x) => x.id > at.id).length} entries written since.`);
}
console.log("Chain intact.");
