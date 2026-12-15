// Identity-provider groups → administrator flag and per-system roles. Pure; no I/O.
// Rule syntax, one per line (lines starting with "#" are comments; group names match case-insensitively):
//   RMF-Admins        = admin
//   RMF-DMA-ISSO      = ISSO @ DMA          (system by acronym, exact name, or #id)
//   RMF-NAVWAR-ISSM   = ISSM @ unit NAVWAR  (organization unit by name, or by path "Navy / NAVWAR" when names repeat)
//   RMF-Users         = signin             (may sign in; used with "require a mapped group")

export type SystemRef = { id: number; name: string; acronym: string | null };
export type UnitRef = { id: number; name: string; path: string };
export type GroupRule = { line: number; group: string; kind: "admin" | "signin" | "role" | "unitrole"; role?: string; systemId?: number; unitId?: number };
export type ParsedMap = { rules: GroupRule[]; errors: string[] };

/** A unit by path ("Navy / NAVWAR", "Navy › NAVWAR"), #id, or unique name. */
export function findUnit(ref: string, units: UnitRef[]): { unit?: UnitRef; error?: string } {
  const t = ref.trim();
  if (/^#\d+$/.test(t)) { const u = units.find((x) => x.id === Number(t.slice(1))); return u ? { unit: u } : { error: `no unit "${t}"` }; }
  const norm = (x: string) => x.split(/\s*[/›>]\s*/).map((p) => p.trim().toLowerCase()).filter(Boolean).join("/");
  if (/[/›>]/.test(t)) { const u = units.find((x) => norm(x.path) === norm(t)); return u ? { unit: u } : { error: `no unit with the path "${t}"` }; }
  const hits = units.filter((x) => x.name.toLowerCase() === t.toLowerCase());
  const [first] = hits;
  if (hits.length === 1 && first) return { unit: first };
  if (hits.length > 1 && first) return { error: `"${t}" names ${hits.length} units; use its path, for example "${first.path.replace(/ › /g, " / ")}"` };
  return { error: `no unit "${t}"` };
}

export function parseGroupMap(text: string, systems: SystemRef[], roles: readonly string[], units: UnitRef[] = []): ParsedMap {
  const rules: GroupRule[] = [], errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const eq = line.lastIndexOf("=");
    if (eq <= 0) { errors.push(`Line ${i + 1}: expected "group = admin", "group = signin" or "group = ROLE @ system".`); return; }
    const group = line.slice(0, eq).trim(), rhs = line.slice(eq + 1).trim();
    if (!group) { errors.push(`Line ${i + 1}: no group name.`); return; }
    if (/^admin$/i.test(rhs)) { rules.push({ line: i + 1, group, kind: "admin" }); return; }
    if (/^sign-?in$/i.test(rhs)) { rules.push({ line: i + 1, group, kind: "signin" }); return; }
    const m = rhs.match(/^([A-Za-z]+)\s*@\s*(.+)$/);
    if (!m) { errors.push(`Line ${i + 1}: "${rhs}" is not admin, signin, ROLE @ system or ROLE @ unit name.`); return; }
    const [, roleName = "", target = ""] = m;
    const role = roles.find((r) => r.toLowerCase() === roleName.toLowerCase());
    if (!role) { errors.push(`Line ${i + 1}: unknown role "${roleName}" (use ${roles.join(", ")}).`); return; }
    const ref = target.trim();
    const um = ref.match(/^unit\s+(.+)$/i);
    if (um) {
      const f = findUnit(um[1] ?? "", units);
      if (!f.unit) { errors.push(`Line ${i + 1}: ${f.error}.`); return; }
      rules.push({ line: i + 1, group, kind: "unitrole", role, unitId: f.unit.id });
      return;
    }
    // Acronyms and names aren't unique: one that fits two systems is refused rather than granting on either.
    const r = ref.toLowerCase(), byAcr = systems.filter((s) => (s.acronym ?? "").toLowerCase() === r), byName = systems.filter((s) => s.name.toLowerCase() === r);
    const hits = ref.startsWith("#") ? systems.filter((s) => s.id === Number(ref.slice(1))) : byAcr.length ? byAcr : byName;
    if (hits.length > 1) { errors.push(`Line ${i + 1}: "${ref}" fits ${hits.length} systems; use the system's #id (${hits.map((s) => `#${s.id}`).join(", ")}).`); return; }
    const sys = hits[0];
    if (!sys) { errors.push(`Line ${i + 1}: no system "${ref}" (use its acronym, exact name, or #id).`); return; }
    rules.push({ line: i + 1, group, kind: "role", role, systemId: sys.id });
  });
  return { rules, errors };
}

/** Group names from a claim value (array or single string). */
export function claimGroups(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim());
  if (typeof v === "string" && v.trim()) return v.split(/[,;]\s*/).map((x) => x.trim()).filter(Boolean);
  return [];
}

/** Entra ID and some others omit a long group list and point to another endpoint instead ("overage"). */
export const groupsOverage = (claims: Record<string, unknown>, claim: string) => {
  const names = claims._claim_names as Record<string, unknown> | undefined;
  return !!names && typeof names === "object" && claim in names;
};

export type Desired = { matched: boolean; admin: boolean; roles: Set<string>; unitRoles: Set<string> };
export const roleKey = (systemId: number, role: string) => `${systemId}|${role}`;

export function desiredAccess(groups: string[], rules: GroupRule[]): Desired {
  const have = new Set(groups.map((g) => g.toLowerCase()));
  const hits = rules.filter((r) => have.has(r.group.toLowerCase()));
  return {
    matched: hits.length > 0, admin: hits.some((r) => r.kind === "admin"),
    roles: new Set(hits.filter((r) => r.kind === "role").map((r) => roleKey(r.systemId!, r.role!))),
    unitRoles: new Set(hits.filter((r) => r.kind === "unitrole").map((r) => roleKey(r.unitId!, r.role!))),
  };
}

/** What to grant and revoke. Only grants that groups made (through this source: "sso" or "ldap") can be revoked; roles given by hand are never touched. */
export function roleChanges(current: { system_id: number; role: string; source: string }[], want: Set<string>, source = "sso") {
  const all = new Set(current.map((r) => roleKey(r.system_id, r.role)));
  const fromGroups = new Set(current.filter((r) => r.source === source).map((r) => roleKey(r.system_id, r.role)));
  return { grant: [...want].filter((k) => !all.has(k)), revoke: [...fromGroups].filter((k) => !want.has(k)) };
}
