// Identity-provider groups → administrator flag and per-system roles. Pure; no I/O.
// Rule syntax, one per line (lines starting with "#" are comments; group names match case-insensitively):
//   RMF-Admins        = admin
//   RMF-DMA-ISSO      = ISSO @ DMA          (system by acronym, exact name, or #id)
//   RMF-Users         = signin             (may sign in; used with "require a mapped group")

export type SystemRef = { id: number; name: string; acronym: string | null };
export type GroupRule = { line: number; group: string; kind: "admin" | "signin" | "role"; role?: string; systemId?: number };
export type ParsedMap = { rules: GroupRule[]; errors: string[] };

export function parseGroupMap(text: string, systems: SystemRef[], roles: readonly string[]): ParsedMap {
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
    if (!m) { errors.push(`Line ${i + 1}: "${rhs}" is not admin, signin or ROLE @ system.`); return; }
    const role = roles.find((r) => r.toLowerCase() === m[1].toLowerCase());
    if (!role) { errors.push(`Line ${i + 1}: unknown role "${m[1]}" (use ${roles.join(", ")}).`); return; }
    const ref = m[2].trim();
    const sys = ref.startsWith("#") ? systems.find((s) => s.id === Number(ref.slice(1)))
      : systems.find((s) => (s.acronym ?? "").toLowerCase() === ref.toLowerCase()) ?? systems.find((s) => s.name.toLowerCase() === ref.toLowerCase());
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

export type Desired = { matched: boolean; admin: boolean; roles: Set<string> };
export const roleKey = (systemId: number, role: string) => `${systemId}|${role}`;

export function desiredAccess(groups: string[], rules: GroupRule[]): Desired {
  const have = new Set(groups.map((g) => g.toLowerCase()));
  const hits = rules.filter((r) => have.has(r.group.toLowerCase()));
  return { matched: hits.length > 0, admin: hits.some((r) => r.kind === "admin"), roles: new Set(hits.filter((r) => r.kind === "role").map((r) => roleKey(r.systemId!, r.role!))) };
}

/** What to grant and revoke. Only grants that groups made can be revoked; roles given by hand are never touched. */
export function roleChanges(current: { system_id: number; role: string; source: string }[], want: Set<string>) {
  const all = new Set(current.map((r) => roleKey(r.system_id, r.role)));
  const fromGroups = new Set(current.filter((r) => r.source === "sso").map((r) => roleKey(r.system_id, r.role)));
  return { grant: [...want].filter((k) => !all.has(k)), revoke: [...fromGroups].filter((k) => !want.has(k)) };
}
