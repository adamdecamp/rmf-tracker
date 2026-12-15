// GitHub Advanced Security alerts for an organization (REST: /orgs/{org}/code-scanning/alerts, /dependabot/alerts,
// /secret-scanning/alerts). Pure. Built from GitHub's REST documentation: states (code scanning open / dismissed /
// fixed; Dependabot open / fixed / dismissed / auto_dismissed; secret scanning open / resolved), rule severities,
// the advisory's CVE, GHSA and cvss_severities, Link-header pagination. The secret-scanning list returns the literal
// secret unless hide_secret=true is sent: the connector always sends it, and this parser drops any "secret" field, so
// a credential never reaches RAMP's database. Not run against a live organization.

import { isObjectLike, asRecord, dig } from "./guards-core.ts";
import { emptyObs, emptyAsset, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const SEV4: Record<string, Severity> = { low: "low", medium: "medium", high: "high", critical: "critical" };
/** Code scanning rule severity when no security severity is given (RAMP's reading): error medium, warning low, note informational. */
const RULE_SEV: Record<string, Severity> = { error: "medium", warning: "low", note: "info" };

export type GhKind = "code" | "dependabot" | "secret";

export function ghAlerts(d: unknown): Record<string, unknown>[] {
  if (!Array.isArray(d)) throw new Error("Expecting a JSON array of alerts, as GitHub's list endpoints return.");
  // Never keep a literal secret, whatever the source sent.
  return d.filter(isObjectLike).map((o: Record<string, unknown>) => { const { secret: _drop, ...rest } = o; return rest; });
}

/** Each alert as a finding on its repository (an application asset). */
export function fromGithubAlerts(kind: GhKind, list: Record<string, unknown>[], label: string): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0;
  for (const a of list) {
    const repo = s(dig(a.repository, "full_name")), num = s(a.number);
    if (!repo || !num) { skipped++; continue; }
    const ref = `github:${repo.toLowerCase()}`;
    if (!assets.has(ref)) assets.set(ref, emptyAsset({ ref, kind: "application", appId: repo.toLowerCase() }));
    const state = s(a.state), base = { assetRef: ref, sourceId: `${kind}:${repo.toLowerCase()}#${num}`, sourceRef: s(a.html_url), detectedAt: iso(a.created_at), firstSeen: iso(a.created_at), lastSeen: iso(a.updated_at) ?? iso(a.created_at), observedAt: iso(a.updated_at) };
    if (kind === "code") {
      const r = asRecord(a.rule), loc = asRecord(dig(a.most_recent_instance, "location"));
      const cwes = (Array.isArray(r.tags) ? r.tags as string[] : []).map((t) => /cwe-0*(\d+)$/i.exec(String(t))?.[1]).filter(Boolean).map((n) => `CWE-${n}`);
      obs.push(emptyObs({ ...base, type: "vulnerability", title: cap(`${s(r.description) ?? s(r.name) ?? s(r.id) ?? "Code scanning alert"} (${repo})`, 300),
        description: cap([s(r.full_description), loc.path ? `Location: ${loc.path}${loc.start_line ? `:${loc.start_line}` : ""}` : "", s(dig(a.most_recent_instance, "message", "text")), dig(a.tool, "name") ? `Tool: ${dig(a.tool, "name")}${dig(a.tool, "version") ? ` ${dig(a.tool, "version")}` : ""}` : ""].filter(Boolean).join("\n"), 4000),
        severityOrig: [s(r.security_severity_level), s(r.severity)].filter(Boolean).join(" / ") || null, severity: SEV4[String(r.security_severity_level)] ?? RULE_SEV[String(r.severity)] ?? null, cwes: [...new Set(cwes)],
        pluginId: s(r.id), statusOrig: [state, s(a.dismissed_reason)].filter(Boolean).join(", ") || null, open: state === "open" ? true : state === "fixed" || state === "dismissed" ? false : null,
        raw: { repo, number: Number(num), rule: s(r.id), tool: s(dig(a.tool, "name")), path: s(loc.path), line: loc.start_line ?? null, ref: s(dig(a.most_recent_instance, "ref")), dismissed_comment: s(a.dismissed_comment) } }));
    } else if (kind === "dependabot") {
      const adv = asRecord(a.security_advisory), vul = asRecord(a.security_vulnerability), pkg = asRecord(dig(a.dependency, "package"));
      const score = Number(dig(adv.cvss_severities, "cvss_v3", "score") ?? dig(adv.cvss_severities, "cvss_v4", "score"));
      const cves = [s(adv.cve_id), ...(Array.isArray(adv.identifiers) ? adv.identifiers.filter((i: unknown) => dig(i, "type") === "CVE").map((i: unknown) => s(dig(i, "value"))) : [])].filter((x): x is string => !!x && /^CVE-\d{4}-\d{4,}$/i.test(x)).map((x) => x.toUpperCase());
      const fixed = s(dig(vul.first_patched_version, "identifier"));
      obs.push(emptyObs({ ...base, type: "vulnerability", title: cap(`${s(adv.summary) ?? s(adv.ghsa_id) ?? "Dependabot alert"}: ${pkg.ecosystem ?? "?"} ${pkg.name ?? "?"} (${repo})`, 300),
        description: cap([s(adv.description)?.slice(0, 2000), dig(a.dependency, "manifest_path") ? `Manifest: ${dig(a.dependency, "manifest_path")}${dig(a.dependency, "scope") ? ` (${dig(a.dependency, "scope")})` : ""}` : "", vul.vulnerable_version_range ? `Vulnerable: ${vul.vulnerable_version_range}` : "", s(adv.ghsa_id)].filter(Boolean).join("\n"), 4000),
        severityOrig: s(adv.severity) ?? s(vul.severity), severity: SEV4[String(adv.severity ?? vul.severity)] ?? (Number.isFinite(score) && score > 0 ? sevFromCvss(score) : null),
        cvss: Number.isFinite(score) && score > 0 ? score : null, cvssVersion: dig(adv.cvss_severities, "cvss_v3", "score") ? "3" : Number.isFinite(score) && score > 0 ? "4" : null, cves: [...new Set(cves)],
        cwes: Array.isArray(adv.cwes) ? adv.cwes.map((c: unknown) => s(dig(c, "cwe_id"))).filter((x): x is string => !!x) : [], remediation: fixed ? `Upgrade ${pkg.name ?? "the package"} to ${fixed} or later.` : null,
        statusOrig: [state, s(a.dismissed_reason)].filter(Boolean).join(", ") || null, open: state === "open" ? true : state === "fixed" || state === "dismissed" || state === "auto_dismissed" ? false : null,
        raw: { repo, number: Number(num), ghsa: s(adv.ghsa_id), ecosystem: s(pkg.ecosystem), package: s(pkg.name), manifest: s(dig(a.dependency, "manifest_path")), first_patched: fixed, epss: adv.epss ?? null } }));
    } else {
      obs.push(emptyObs({ ...base, type: "alert", title: cap(`Exposed secret: ${s(a.secret_type_display_name) ?? s(a.secret_type) ?? "secret"} (${repo})`, 300),
        description: cap([`Secret type: ${s(a.secret_type) ?? "?"}.`, s(a.validity) ? `Validity: ${a.validity}.` : "", a.publicly_leaked ? "Publicly leaked." : "", a.push_protection_bypassed ? "Pushed past push protection." : "", "The secret itself is not stored in RAMP."].filter(Boolean).join(" "), 2000),
        severityOrig: s(a.validity), severity: a.validity === "inactive" ? "medium" : "high",
        statusOrig: [state, s(a.resolution)].filter(Boolean).join(", ") || null, open: state === "open" ? true : state === "resolved" ? false : null,
        raw: { repo, number: Number(num), secret_type: s(a.secret_type), provider: s(a.provider), validity: s(a.validity), resolution: s(a.resolution), publicly_leaked: a.publicly_leaked ?? null } }));
    }
  }
  if (skipped) warn.push(`${skipped} alert(s) without a repository or number were skipped.`);
  if (kind === "secret" && obs.length) warn.push("Exposed secrets are rated high (medium when GitHub reports the secret inactive): RAMP's rating. The secret values are never stored.");
  if (kind === "code" && obs.some((o) => !o.severityOrig?.match(/low|medium|high|critical/))) warn.push("Code scanning alerts without a security severity are rated from the rule severity (error medium, warning low, note informational): RAMP's reading.");
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
