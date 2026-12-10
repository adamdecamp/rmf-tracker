// Bulk account provisioning (AC-2): read a roster of accounts and their roles, and plan what to create or add.
// Imports only ever add; they never remove a role, disable an account or grant administrator rights. Pure.

export const ROLE_IDS = ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO", "VIEW"] as const;
export const HEAD = ["Username", "Name", "Email", "DoD ID (EDIPI)", "UPN", "System roles", "Unit roles"] as const;

export type Entry = { line: number; username: string; name: string; email: string; edipi: string; upn: string; roles: { target: string; role: string }[]; unitRoles: { target: string; role: string }[] };

const COLS: [keyof Omit<Entry, "line" | "roles" | "unitRoles"> | "roles" | "unitRoles", RegExp][] = [
  ["username", /^(user ?name|login|account)$/i], ["name", /^(name|display ?name|full ?name)$/i], ["email", /^e-?mail( address)?$/i],
  ["edipi", /^(dod ?id|edipi|dod ?id \(edipi\))$/i], ["upn", /^(upn|user principal name)$/i],
  ["roles", /^(system ?roles|roles)$/i], ["unitRoles", /^(unit ?roles|organization ?roles)$/i],
];

/** "DMA:ISSO; Enterprise Common Services:VIEW" → [{target, role}], splitting on the last colon of each part. */
export function parseRoles(v: string) {
  const out: { target: string; role: string }[] = [], bad: string[] = [];
  for (const part of v.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const i = part.lastIndexOf(":");
    const target = i > 0 ? part.slice(0, i).trim() : "", role = i > 0 ? part.slice(i + 1).trim().toUpperCase() : "";
    if (!target || !(ROLE_IDS as readonly string[]).includes(role)) bad.push(part);
    else out.push({ target, role });
  }
  return { out, bad };
}

/** Rows above the header (a classification banner, a title) are skipped. */
export function parseRoster(all: string[][]): { entries: Entry[]; errors: string[] } {
  const errors: string[] = [];
  const hi = Math.max(0, all.findIndex((r) => r.some((c) => COLS[0][1].test(String(c ?? "").trim()))));
  const rows = all.slice(hi), skip = hi;
  const head = (rows[0] ?? []).map((h) => String(h ?? "").trim());
  const idx = new Map(COLS.map(([k, re]) => [k, head.findIndex((h) => re.test(h))]));
  if (idx.get("username")! < 0) return { entries: [], errors: ["The roster needs a Username column."] };
  const entries: Entry[] = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2 + skip;
    const cell = (k: string) => { const j = idx.get(k as never)!; return j >= 0 ? unguard(String(r[j] ?? "").trim()) : ""; };
    if (!r.some((c) => String(c ?? "").trim())) return;
    const username = cell("username");
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) { errors.push(`Row ${line}: username "${username}" must be 3–64 letters, digits, dot, dash or underscore.`); return; }
    const email = cell("email"), edipi = cell("edipi").replace(/\s+/g, ""), upn = cell("upn").toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errors.push(`Row ${line}: ${username} has an invalid e-mail address.`); return; }
    if (edipi && !/^\d{10}$/.test(edipi)) { errors.push(`Row ${line}: ${username}'s DoD ID (EDIPI) must be 10 digits.`); return; }
    if (upn && !/^[^\s@]+@[^\s@]+$/.test(upn)) { errors.push(`Row ${line}: ${username}'s UPN must look like 1234567890@mil.`); return; }
    const sr = parseRoles(cell("roles")), ur = parseRoles(cell("unitRoles"));
    if (sr.bad.length || ur.bad.length) { errors.push(`Row ${line}: ${username} has role entries that aren't "Name:ROLE" with a known role (${[...sr.bad, ...ur.bad].join("; ")}); roles are ${ROLE_IDS.join(", ")}.`); return; }
    entries.push({ line, username, name: cell("name").slice(0, 200), email, edipi, upn, roles: sr.out, unitRoles: ur.out });
  });
  const seen = new Map<string, number>();
  for (const e of entries) {
    const k = e.username.toLowerCase();
    if (seen.has(k)) errors.push(`Row ${e.line}: ${e.username} also appears on row ${seen.get(k)}.`);
    else seen.set(k, e.line);
  }
  return { entries, errors };
}

export type Ctx = {
  users: Map<string, { id: number; name: string; email: string | null; edipi: string | null; upn: string | null; active: boolean }>; // by lower-case username
  edipiOwner: Map<string, string>; upnOwner: Map<string, string>; // identifier → lower-case username
  systems: Map<string, number>; units: Map<string, number>; // lower-case acronym, name or "#id" → id; AMBIGUOUS when it names several
  held: Set<string>; // "user|system|ROLE" and "user|unit:ID|ROLE" for roles already held (lower-case user)
  conflicts: (role: string, heldOnSystem: string[]) => string | null;
  heldOn: (user: string, systemId: number) => string[];
};
export type Plan = {
  create: Entry[]; update: { entry: Entry; fields: string[] }[]; grants: { username: string; systemId: number; target: string; role: string }[];
  unitGrants: { username: string; unitId: number; target: string; role: string }[]; unchanged: number; warnings: string[]; errors: string[];
};

/** The id a roster key maps to when it names more than one system or unit. */
export const AMBIGUOUS = -1;

/** Lookup keys for systems or units: each lower-case name and acronym, and "#id". A key two records share maps to AMBIGUOUS. */
export function targetKeys(rows: { id: number; names: (string | null)[] }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    m.set(`#${r.id}`, r.id);
    for (const n of new Set(r.names.filter((x): x is string => !!x).map((x) => x.toLowerCase()))) m.set(n, m.has(n) && m.get(n) !== r.id ? AMBIGUOUS : r.id);
  }
  return m;
}

export function planRoster(entries: Entry[], ctx: Ctx): Plan {
  const p: Plan = { create: [], update: [], grants: [], unitGrants: [], unchanged: 0, warnings: [], errors: [] };
  const claimEdipi = new Map<string, string>(), claimUpn = new Map<string, string>();
  for (const e of entries) {
    const k = e.username.toLowerCase(), cur = ctx.users.get(k);
    for (const [val, owners, claims, what] of [[e.edipi, ctx.edipiOwner, claimEdipi, "DoD ID"], [e.upn, ctx.upnOwner, claimUpn, "UPN"]] as const) {
      if (!val) continue;
      const owner = owners.get(val) ?? claims.get(val);
      if (owner && owner !== k) p.errors.push(`Row ${e.line}: ${e.username}'s ${what} ${val} already belongs to ${owner}.`);
      claims.set(val, k);
    }
    if (cur && !cur.active) p.warnings.push(`${e.username} is disabled; roles are added but the account stays disabled.`);
    const fields: string[] = [];
    if (cur) {
      if (e.name && e.name !== cur.name) fields.push("name");
      if (e.email && e.email.toLowerCase() !== (cur.email ?? "").toLowerCase()) fields.push("email");
      if (e.edipi && e.edipi !== cur.edipi) { if (cur.edipi) p.errors.push(`Row ${e.line}: ${e.username} already has DoD ID ${cur.edipi}; change it on the Users page, not by import.`); else fields.push("DoD ID"); }
      if (e.upn && e.upn !== (cur.upn ?? "").toLowerCase()) { if (cur.upn) p.errors.push(`Row ${e.line}: ${e.username} already has UPN ${cur.upn}; change it on the Users page, not by import.`); else fields.push("UPN"); }
    }
    let added = 0;
    for (const r of e.roles) {
      const sid = ctx.systems.get(r.target.toLowerCase());
      if (sid === undefined) { p.errors.push(`Row ${e.line}: no system named or abbreviated "${r.target}".`); continue; }
      if (sid === AMBIGUOUS) { p.errors.push(`Row ${e.line}: "${r.target}" names more than one system; give it as #id (the number in the system's address).`); continue; }
      if (ctx.held.has(`${k}|${sid}|${r.role}`) || p.grants.some((g) => g.username.toLowerCase() === k && g.systemId === sid && g.role === r.role)) continue;
      const already = [...(cur ? ctx.heldOn(k, sid) : []), ...p.grants.filter((g) => g.username.toLowerCase() === k && g.systemId === sid).map((g) => g.role)];
      const c = ctx.conflicts(r.role, already);
      if (c) p.warnings.push(`${e.username} on ${r.target}: ${c}`);
      p.grants.push({ username: e.username, systemId: sid, target: r.target, role: r.role });
      added++;
    }
    for (const r of e.unitRoles) {
      const uid = ctx.units.get(r.target.toLowerCase());
      if (uid === undefined) { p.errors.push(`Row ${e.line}: no organization unit named "${r.target}".`); continue; }
      if (uid === AMBIGUOUS) { p.errors.push(`Row ${e.line}: "${r.target}" names more than one organization unit; give it as #id.`); continue; }
      if (ctx.held.has(`${k}|unit:${uid}|${r.role}`)) continue;
      p.unitGrants.push({ username: e.username, unitId: uid, target: r.target, role: r.role });
      added++;
    }
    if (!cur) p.create.push(e);
    else if (fields.length) p.update.push({ entry: e, fields });
    else if (!added) p.unchanged++;
  }
  return p;
}

/**
 * One CSV cell. A value a spreadsheet would run as a formula (starting =, +, -, @, tab or return) gets a leading apostrophe,
 * as the other CSV exports do; the import takes it off again.
 */
const quote = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** A cell as exported, without the apostrophe that kept a spreadsheet from running it as a formula. */
const unguard = (v: string) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);
/** The roster as CSV, in the same columns the import reads. */
export function rosterCsv(rows: { username: string; name: string; email: string | null; edipi: string | null; upn: string | null; roles: string; unitRoles: string }[]) {
  return [HEAD.join(","), ...rows.map((r) => [r.username, r.name, r.email ?? "", r.edipi ?? "", r.upn ?? "", r.roles, r.unitRoles].map((v) => quote(String(v))).join(","))].join("\r\n") + "\r\n";
}
