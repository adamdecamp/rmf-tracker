// SonarQube security issues (Web API api/issues/search). Pure. Built from the Web API specification SonarQube Cloud
// publishes (sonarcloud.io/api/webservices/list and its response example): api/issues/search with componentKeys,
// impactSoftwareQualities (SECURITY), issueStatuses (OPEN, CONFIRMED, FALSE_POSITIVE, ACCEPTED, FIXED, DEFERRED), p and ps
// (at most 500), and the paging object; the issue (key, rule, component, project, line, message, issueStatus,
// impacts[{softwareQuality, severity INFO / LOW / MEDIUM / HIGH / BLOCKER}], creationDate, updateDate, tags) and the
// components list (key, path, longName); and api/projects/search (organization, p, ps). SonarQube Server publishes the
// same reference only inside each instance. Not run against a live organization or server.

import { isObjectLike, dig } from "./guards-core.ts";
import { emptyObs, emptyAsset, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

export type SonarPage = { issues: Record<string, unknown>[]; components: Record<string, unknown>[]; total: number | null; pageIndex: number; pageSize: number };
export function sonarIssuesPage(d: unknown): SonarPage {
  const o: unknown = d;
  if (!isObjectLike(o) || !Array.isArray(o.issues)) throw new Error("Expecting a SonarQube api/issues/search response ({ \"issues\": [...] }).");
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
  return { issues: o.issues.filter(isObjectLike), components: Array.isArray(o.components) ? o.components : [], total: n(dig(o.paging, "total") ?? o.total), pageIndex: n(dig(o.paging, "pageIndex") ?? o.p) ?? 1, pageSize: n(dig(o.paging, "pageSize") ?? o.ps) ?? 100 };
}
export function sonarProjectKeys(d: unknown): { keys: string[]; total: number | null } {
  const o: unknown = d;
  if (!isObjectLike(o) || !Array.isArray(o.components)) throw new Error("Expecting a SonarQube api/projects/search response ({ \"components\": [...] }).");
  const t = Number(dig(o.paging, "total"));
  return { keys: o.components.map((c: unknown) => s(dig(c, "key"))).filter((k: string | null): k is string => !!k), total: Number.isFinite(t) ? t : null };
}

const SEV: Record<string, Severity> = { BLOCKER: "critical", HIGH: "high", MEDIUM: "medium", LOW: "low", INFO: "info" };

/**
 * Each project is an application asset; each issue with a security impact is a vulnerability on it. OPEN and CONFIRMED
 * are open, FIXED closed; FALSE_POSITIVE, ACCEPTED and DEFERRED are decisions made in SonarQube, kept for review rather
 * than closed. Severity is the security impact's severity (BLOCKER read as critical).
 */
export function fromSonarIssues(issues: Record<string, unknown>[], components: Record<string, unknown>[], label: string, opts: { complete?: string[] } = {}): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  const path = new Map(components.map((c) => [String(c?.key ?? ""), s(c?.path) ?? s(c?.longName)]));
  let skipped = 0, decided = 0;
  const asset = (project: string) => { const ref = `sonar:${project}`; if (!assets.has(ref)) assets.set(ref, emptyAsset({ ref, kind: "application", appId: project })); return ref; };
  for (const p of opts.complete ?? []) asset(p);
  for (const i of issues) {
    const key = s(i.key), project = s(i.project), message = s(i.message);
    if (!key || !project || !message) { skipped++; continue; }
    const sec = (Array.isArray(i.impacts) ? i.impacts : []).find((x: unknown) => dig(x, "softwareQuality") === "SECURITY");
    const status = s(i.issueStatus) ?? s(i.status);
    const open = status === "OPEN" || status === "CONFIRMED" || status === "REOPENED" ? true : status === "FIXED" || status === "CLOSED" ? false : null;
    if (open === null) decided++;
    const file = path.get(String(i.component)) ?? (String(i.component ?? "").startsWith(`${project}:`) ? String(i.component).slice(project.length + 1) : null);
    obs.push(emptyObs({
      type: "vulnerability", assetRef: asset(project), sourceId: key, title: message.slice(0, 300),
      description: [`Rule ${s(i.rule) ?? "?"}${file ? ` in ${file}${i.line ? `, line ${i.line}` : ""}` : ""}.`, Array.isArray(i.tags) && i.tags.length ? `Tags: ${i.tags.slice(0, 10).join(", ")}.` : "", s(i.resolution) ? `Resolution ${i.resolution}.` : ""].filter(Boolean).join(" "),
      severityOrig: sec?.severity ? `security impact ${sec.severity}` : s(i.severity), severity: SEV[String(sec?.severity)] ?? null, pluginId: s(i.rule),
      detectedAt: iso(i.creationDate), firstSeen: iso(i.creationDate), lastSeen: iso(i.updateDate), observedAt: iso(i.updateDate),
      statusOrig: status, open, reviewNeeded: open === null,
      raw: { project, component: s(i.component), file, line: typeof i.line === "number" ? i.line : null, rule: s(i.rule), tags: Array.isArray(i.tags) ? i.tags.slice(0, 20) : [], clean_code_attribute: s(i.cleanCodeAttribute) },
    }));
  }
  if (skipped) warn.push(`${skipped} issue(s) without a key, project or message were skipped.`);
  if (decided) warn.push(`${decided} issue(s) marked false positive, accepted or deferred in SonarQube: kept for review, not closed.`);
  if (obs.length) warn.push("Severity is the issue's security impact severity; BLOCKER reads as critical.");
  const complete = opts.complete ?? [];
  return { assets: [...assets.values()], identities: [], obs, coverage: complete.length ? [{ assetRefs: complete.map((p) => `sonar:${p}`), scope: "vuln" }] : [], warnings: warn, sourceLabel: label };
}
