// Setup for the page check (scripts/page-check/run.mjs), run against a temporary data directory (RMF_DATA_DIR): one
// account per role on synthetic systems, and a session for each written to E2E_DIR/sessions.json. No passwords: each
// account gets a placeholder hash and signs in only through the session made here. All data is synthetic.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const E = process.env.E2E_DIR!;
const lib = (m: string) => import(pathToFileURL(path.resolve("src/lib", m)).href);
const { get, run, setSetting } = await lib("db.ts");
const { saveDirective, assignSystems } = await lib("directives.ts");

setSetting("org_name", "CHECK Pages Organization");
const mk = (username: string, admin: boolean) => {
  run("INSERT OR IGNORE INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)", username, `Check ${username}`, "not-a-real-hash", admin ? 1 : 0);
  return get("SELECT * FROM users WHERE username = ?", username);
};
const users = { admin: mk("check-admin", true), isso: mk("check-isso", false), issm: mk("check-issm", false), sca: mk("check-sca", false), ao: mk("check-ao", false), none: mk("check-no-role", false) };
const sys = (name: string, acronym: string, ccp: number, rev: string) =>
  Number(run("INSERT INTO systems(name, acronym, description, system_type, is_ccp, control_rev) VALUES (?,?,?,?,?,?)", name, acronym, `${name} (check data)`, ccp ? "Common Control Provider" : "Major Application", ccp, rev).lastInsertRowid);
const systems = [sys("CHECK Mission Application", "CMA", 0, "rev5"), sys("CHECK Common Services", "CCS", 1, "rev5"), sys("CHECK Legacy System", "CLS", 0, "rev4")];
for (const s of systems) for (const [who, role] of [["admin", "SO"], ["isso", "ISSO"], ["issm", "ISSM"], ["sca", "SCA"], ["ao", "AO"]] as const)
  run("INSERT OR IGNORE INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", s, users[who].id, role);
const d = saveDirective(users.admin, null, { number: "CHECK TASKORD 1", kind: "TASKORD", title: "Check order", issuer: "CHECK JFHQ", issued_on: "2026-12-01", ack_due: "2026-12-05", comply_due: "2027-01-31", report_due: null, actions: "Patch it", reference: "", controls: "SI-2", pkg_query: "", pkg_versions: "" });
assignSystems(users.admin, d, systems);

// A session per account, as a sign-in would make (the cookie carries the token; the database keeps its hash).
const sessions: Record<string, string> = {};
for (const [who, u] of Object.entries(users)) {
  const token = crypto.randomBytes(32).toString("base64url");
  run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?,?)", crypto.createHash("sha256").update(token).digest("hex"), u.id, new Date(Date.now() + 8 * 3600_000).toISOString(), new Date().toISOString());
  sessions[who] = token;
}
fs.writeFileSync(path.join(E, "sessions.json"), JSON.stringify(sessions));
console.log(`  setup: ${Object.keys(users).length} accounts, ${systems.length} systems, 1 directive`);
