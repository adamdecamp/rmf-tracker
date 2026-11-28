// Verify the RMF Tracker audit log hash chain offline (AU-9, AU-11): exports, archives and database copies.
// Usage: pnpm verify-audit <file> [<file> ...] [--head <hash>]
//   Files may be JSON exports (audit_log_*.json), retention archives (audit-archive-*.json.gz) and database copies (rmf.db),
//   in any order. Together they are merged and checked as one chain; pass every archive plus the database (or a recent
//   export) to check the whole history from the first entry. A database is opened read-only.
//   --head: a head hash recorded earlier (for example in an assessment record). It must still be in the chain,
//   which proves no entry up to that point was removed from the end.
//   Exits 1 if anything fails to verify.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lib = (f) => import(pathToFileURL(path.join(root, "src", "lib", f)).href);
const { GENESIS } = await lib("audit-chain-core.ts");
const { checkArchive, verifySeries, FORMAT } = await lib("audit-archive-core.ts");

const args = process.argv.slice(2);
const hi = args.indexOf("--head");
const known = hi >= 0 ? (args[hi + 1] ?? "").toLowerCase() : null;
const files = args.filter((a, i) => !a.startsWith("--") && (hi < 0 || i !== hi + 1));
if (!files.length || (hi >= 0 && !/^[0-9a-f]{64}$/.test(known))) { console.error("Usage: pnpm verify-audit <export.json | archive.json.gz | rmf.db> [...] [--head <64-hex hash>]"); process.exit(2); }

const fail = (m) => { console.error(`BROKEN: ${m}`); process.exit(1); };
const parts = [];
for (const f of files) {
  const file = path.resolve(f);
  if (!fs.existsSync(file)) { console.error(`${file} does not exist.`); process.exit(2); }
  let buf = fs.readFileSync(file);
  const name = path.basename(file);
  if (buf.subarray(0, 16).toString("latin1").startsWith("SQLite format 3")) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    const entries = db.prepare("SELECT id, at, user_id, username, system_id, action, entity, entity_id, details, prev_hash, hash FROM audit_log ORDER BY id").all();
    const anchor = db.prepare("SELECT value FROM settings WHERE key = 'audit_chain_anchor'").get()?.value || GENESIS;
    db.close();
    parts.push({ name, anchor, entries });
    console.log(`${name}: database, ${entries.length} entries${anchor !== GENESIS ? ", continuing from archived entries" : ""}`);
    continue;
  }
  if (buf[0] === 0x1f && buf[1] === 0x8b) { try { buf = zlib.gunzipSync(buf); } catch { fail(`${name} is not a readable gzip file.`); } }
  let doc;
  try { doc = JSON.parse(buf.toString("utf8")); } catch { console.error(`${name}: not JSON, a gzip archive or an SQLite database.`); process.exit(2); }
  if (doc.format !== FORMAT || !Array.isArray(doc.entries)) { console.error(`${name}: not an RMF Tracker audit log export or archive.`); process.exit(2); }
  if (doc.kind === "archive") {
    const p = checkArchive(doc);
    if (p) fail(`${name}: ${p}`);
    console.log(`${name}: archive, entries ${doc.archive.from_id}–${doc.archive.to_id} (${doc.archive.first_at} to ${doc.archive.last_at}), intact`);
  } else {
    console.log(`${name}: export, ${doc.entries.length} entries`);
    if (doc.verification?.head && doc.entries.length) {
      const own = verifySeries([{ anchor: doc.anchor || GENESIS, entries: doc.entries }]).result;
      if (own.ok && own.head !== doc.verification.head) fail(`${name} says its head is ${doc.verification.head}, but its entries end at ${own.head}.`);
    }
  }
  parts.push({ name, anchor: doc.anchor || doc.archive?.anchor || GENESIS, entries: doc.entries });
}

const { result: r, anchor, rows } = verifySeries(parts);
console.log(`Together: ${rows} entries (${r.checked} verified, ${r.unsealed} written before the chain started)`);
console.log(`Head hash: ${r.head ?? "none"}`);
if (!r.ok) fail(`at entry ${r.firstBad.id}: ${r.firstBad.reason}${/does not link/.test(r.firstBad.reason) ? " (or an archive covering the entries before it was not supplied)" : ""}`);
if (known) {
  const all = parts.flatMap((p) => p.entries);
  const at = all.find((x) => x.hash === known);
  if (!at) fail(`the recorded head ${known} is not in the chain. Entries were removed from the end, or this is a different log.`);
  console.log(`Recorded head found at entry ${at.id}; ${new Set(all.filter((x) => x.id > at.id).map((x) => x.id)).size} entries written since.`);
}
console.log(anchor === GENESIS ? "Chain intact from the first entry." : "Chain intact from the earliest file supplied. It continues archived entries that were not supplied; add those archives to check the full history.");
