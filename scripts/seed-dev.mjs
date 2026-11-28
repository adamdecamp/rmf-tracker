// Development only: adds the test accounts in tests/fixtures/dev-accounts.json and two demo
// systems with role assignments. Run after first-time setup:  node scripts/seed-dev.mjs
// Never run against a real deployment.
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbFile = path.join(process.env.RMF_DATA_DIR ?? path.join(root, "data", "runtime"), "rmf.db");
if (!fs.existsSync(dbFile)) { console.error("Run first-time setup in the app first."); process.exit(1); }
const accountsFile = path.join(root, "tests", "fixtures", "dev-accounts.json");
if (!fs.existsSync(accountsFile)) {
  // First run on a fresh clone: make local test accounts with random passwords. The file is git-ignored.
  const pw = () => crypto.randomBytes(15).toString("base64url");
  const accounts = [["admin", "Test Admin"], ["ISSO", "Test ISSO"], ["SCA", "Test Assessor"], ["AO", "Test AO"], ["ISSM", "Test ISSM"]]
    .map(([role, display_name]) => ({ username: `${role.toLowerCase()}.test`, display_name, password: pw(), role }));
  fs.mkdirSync(path.dirname(accountsFile), { recursive: true });
  fs.writeFileSync(accountsFile, JSON.stringify({ note: "Local development test accounts only. Never use on a real deployment.", accounts }, null, 2) + "\n");
  console.log(`Created ${path.relative(root, accountsFile)} with random passwords for the test accounts.`);
}
const { accounts } = JSON.parse(fs.readFileSync(accountsFile, "utf8"));
const db = new DatabaseSync(dbFile);
const hash = (pw) => { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString("base64")}$${crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString("base64")}`; };

const ids = {};
for (const a of accounts) {
  const row = db.prepare("SELECT id FROM users WHERE username = ?").get(a.username);
  ids[a.role] = row ? row.id : Number(db.prepare("INSERT INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)").run(a.username, a.display_name, hash(a.password), a.role === "admin" ? 1 : 0).lastInsertRowid);
}
const sys = (name, acronym, ccp, rev) => {
  const r = db.prepare("SELECT id FROM systems WHERE name = ?").get(name);
  return r ? r.id : Number(db.prepare("INSERT INTO systems(name, acronym, description, system_type, is_ccp, control_rev) VALUES (?,?,?,?,?,?)").run(name, acronym, `${name} (demo data)`, ccp ? "Common Control Provider" : "Major Application", ccp ? 1 : 0, rev).lastInsertRowid);
};
const app = sys("Demo Mission Application", "DMA", 0, "rev5");
const ccp = sys("Enterprise Common Services", "ECS", 1, "rev5");
const legacy = sys("Legacy Logistics System", "LLS", 0, "rev4");
const role = db.prepare("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)");
for (const s of [app, ccp, legacy]) {
  role.run(s, ids.admin, "SO"); role.run(s, ids.ISSO, "ISSO"); role.run(s, ids.ISSM, "ISSM"); role.run(s, ids.SCA, "SCA"); role.run(s, ids.AO, "AO");
}
console.log(`Seeded ${accounts.length} accounts and systems ${app}, ${ccp}, ${legacy}.`);
