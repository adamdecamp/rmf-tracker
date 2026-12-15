// Forescout eyeSight endpoints and policy-rule matches through the eyeExtend Web API Plugin. Pure. Built from
// Forescout's Web API Plugin guide (docs.forescout.com, "RESTful Web Service Interaction", "Retrieve a List of Active
// Endpoints", "Retrieve Policy Information"): POST /api/login (form user name and password) returns a JWT valid five
// minutes, sent as the Authorization header; GET /api/hosts returns { hosts: [{ hostId, ip, mac, _links }] } ("undefined"
// when an address is unknown); GET /api/policies returns { policies: [{ policyId, name, description, rules: [{ ruleId,
// name, description }] }] }; GET /api/hosts?matchRuleId={ruleId} returns the endpoints a policy rule selects. Policy and
// rule IDs are 64-bit integers, which JavaScript numbers can't hold exactly, so they are read as strings. Not run
// against a live instance.

import { isObjectLike, dig, asArray } from "./guards-core.ts";
import { emptyObs, emptyAsset, isIp, type Batch, type Obs, type AssetObs } from "./integ-core.ts";

/** JSON.parse with the 64-bit ID fields kept as exact strings. */
export function fsJson(text: string): unknown {
  return JSON.parse(text.replace(/("(?:policyId|ruleId|hostId)"\s*:\s*)(-?\d+)(?=\s*[,}\]])/g, '$1"$2"'));
}

const addr = (v: unknown) => { const t = v == null ? "" : String(v).trim(); return !t || t === "undefined" || t === "null" ? null : t; };
const macOf = (v: unknown) => { const t = addr(v)?.toLowerCase().replace(/[^0-9a-f]/g, ""); return t && t.length === 12 ? t.match(/../g)!.join(":") : null; };

export function fsHosts(d: unknown): Record<string, unknown>[] {
  const h = dig(d, "hosts");
  if (!Array.isArray(h)) throw new Error("Expecting a Forescout Web API hosts response ({ \"hosts\": [...] }).");
  return h.filter(isObjectLike);
}

export type FsRule = { ruleId: string; name: string; policy: string; description: string | null };
export function fsRules(d: unknown): FsRule[] {
  const p = dig(d, "policies");
  if (!Array.isArray(p)) throw new Error("Expecting a Forescout Web API policies response ({ \"policies\": [...] }).");
  return p.flatMap((pol: unknown) => asArray(dig(pol, "rules")).filter((r: unknown) => dig(r, "ruleId") != null).map((r: unknown) => ({ ruleId: String(dig(r, "ruleId")), name: String(dig(r, "name") ?? ""), policy: String(dig(pol, "name") ?? ""), description: dig(r, "description") ? String(dig(r, "description")) : null })));
}

/** Picks the rules named in the setting: rule IDs, or rule names (case-insensitive), separated by semicolons. */
export function fsPickRules(all: FsRule[], wanted: string): { rules: FsRule[]; missing: string[]; ambiguous: string[] } {
  const rules = new Map<string, FsRule>(), missing: string[] = [], ambiguous: string[] = [];
  for (const w of wanted.split(";").map((x) => x.trim()).filter(Boolean)) {
    const hit = /^-?\d+$/.test(w) ? all.filter((r) => r.ruleId === w) : all.filter((r) => r.name.toLowerCase() === w.toLowerCase());
    if (!hit.length) missing.push(w); else { if (hit.length > 1) ambiguous.push(w); for (const r of hit) rules.set(r.ruleId, r); }
  }
  return { rules: [...rules.values()], missing, ambiguous };
}

/**
 * Active endpoints are assets (IP, MAC). Each endpoint a chosen rule selects is an open configuration finding (RAMP's
 * reading of that rule as non-compliance, medium). Every active endpoint was evaluated against the chosen rules, so the
 * batch covers them for those rules: an endpoint that no longer matches becomes "not detected", never closed.
 */
export function fromForescout(hosts: Record<string, unknown>[], matches: Map<string, Record<string, unknown>[]>, rules: FsRule[], label: string, now = new Date()): Batch {
  const nowIso = now.toISOString(), assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  const add = (h: Record<string, unknown>) => {
    const id = h.hostId != null ? String(h.hostId) : null; if (!id) return null;
    const ref = `fs:${id}`;
    if (!assets.has(ref)) { const ip = addr(h.ip); assets.set(ref, emptyAsset({ ref, ip: ip && isIp(ip) ? ip : null, mac: macOf(h.mac), agentId: id })); }
    return ref;
  };
  for (const h of hosts) add(h);
  for (const r of rules) {
    const list = matches.get(r.ruleId) ?? [];
    for (const h of list) {
      const ref = add(h); if (!ref) continue;
      const a = assets.get(ref)!;
      obs.push(emptyObs({
        type: "configuration", assetRef: ref, sourceId: `${ref.slice(3)}|rule:${r.ruleId}`, title: `${r.policy ? `${r.policy}: ` : ""}${r.name || `rule ${r.ruleId}`}`.slice(0, 300),
        description: [`Forescout eyeSight policy rule matched${a.ip ? ` for ${a.ip}` : ""}.`, r.description ?? "", "RAMP's check: endpoints this rule selects are out of compliance."].filter(Boolean).join(" "),
        severity: "medium", statusOrig: "matched", open: true, detectedAt: nowIso, observedAt: nowIso, provenance: "api",
        raw: { benchmark: `forescout:${r.ruleId}`, host_id: ref.slice(3), rule_id: r.ruleId, rule: r.name, policy: r.policy },
      }));
    }
    if (list.length) warn.push(`${list.length} endpoint(s) matched "${r.policy ? `${r.policy}: ` : ""}${r.name}".`);
  }
  const refs = [...assets.keys()];
  const coverage = refs.length ? rules.map((r) => ({ assetRefs: refs, scope: `config:forescout:${r.ruleId}` })) : [];
  if (rules.length) warn.push("Severity is RAMP's reading: medium for an endpoint a non-compliance rule selects. An endpoint that stops matching is marked not detected, pending verification.");
  else warn.push("No non-compliance rules chosen: endpoints only.");
  return { assets: [...assets.values()], identities: [], obs, coverage, warnings: warn, sourceLabel: label };
}
