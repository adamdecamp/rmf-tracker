// HCL BigFix computers and relevant patch Fixlets, from the REST API's session relevance queries. Pure. Built from the
// BigFix developer documentation (developer.bigfix.com): GET /api/query?relevance=...&output=json returning
// {"result":[...],"plural":...,"type":...}; the session relevance inspectors of bes computer (id, name, hostname,
// ip address, operating system, agent version, last report time, relevant fixlets) and bes fixlet (id, name, site,
// fixlet flag, default action, source severity, cve id list, source release date, applicable computer count); string
// concatenation with & and concatenation <string> of <string>; and "as string" casts. The documentation doesn't show the
// JSON layout of tuple results, so each query returns one delimited string per row. Not run against a live server.

import { isObjectLike } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

export const BF_SEP = "||";
const PATCHES = `fixlet flag of it and exists default action of it`;

/** The three session relevance queries: computers, the patch Fixlets relevant somewhere, and which are relevant where. */
export function bigfixQueries(scope: "cve" | "all") {
  const which = `${PATCHES} and applicable computer count of it > 0${scope === "cve" ? ` and exists cve id lists whose (it != "") of it` : ""}`;
  return {
    computers: `(id of it as string & "${BF_SEP}" & concatenation ";" of (last report times of it as string) & "${BF_SEP}" & concatenation ";" of operating systems of it & "${BF_SEP}" & concatenation ";" of agent versions of it & "${BF_SEP}" & concatenation ";" of (ip addresses of it as string) & "${BF_SEP}" & concatenation ";" of hostnames of it & "${BF_SEP}" & concatenation ";" of names of it) of bes computers`,
    fixlets: `(name of site of it & "${BF_SEP}" & id of it as string & "${BF_SEP}" & concatenation ";" of source severities of it & "${BF_SEP}" & concatenation ";" of cve id lists of it & "${BF_SEP}" & concatenation ";" of (source release dates of it as string) & "${BF_SEP}" & name of it) of bes fixlets whose (${which})`,
    relevant: `(id of it as string & "${BF_SEP}" & concatenation ";;" of (name of site of it & "/" & id of it as string) of relevant fixlets whose (${PATCHES}) of it) of bes computers`,
  };
}

/** The result strings of a JSON query response. */
export function bigfixResult(d: unknown): string[] {
  const o: unknown = d;
  if (!isObjectLike(o) || !Array.isArray(o.result)) throw new Error("Expecting a BigFix REST API query response in JSON ({\"result\": [...]}, from /api/query with output=json).");
  return o.result.map((x: unknown) => String(x ?? ""));
}

const split = (row: string, n: number) => { const p = row.split(BF_SEP); return p.length > n ? [...p.slice(0, n - 1), p.slice(n - 1).join(BF_SEP)] : p; };
const when = (v: string) => { const t = Date.parse(v.trim()); return v.trim() && !Number.isNaN(t) ? new Date(t).toISOString() : null; };
const SEV: Record<string, Severity> = { critical: "critical", important: "high", high: "high", moderate: "medium", medium: "medium", low: "low" };

export type BigfixData = { computers: string[]; fixlets: string[]; relevant: string[] };

/**
 * Computers are assets. A computer that last reported more than `days` ago (or never) is an open configuration
 * finding, and its relevance results aren't trusted: only computers that reported within `days` are re-checked. Each
 * patch Fixlet relevant to a reporting computer is an open vulnerability finding (CVEs from the Fixlet); a Fixlet no
 * longer relevant on a re-checked computer is marked not detected (never closed). Severity is the Fixlet's source
 * severity, read as critical, high (Important), medium (Moderate) and low; others are left unknown.
 */
export function fromBigfix(d: BigfixData, label: string, opts: { days: number; now?: Date }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [], fresh: string[] = [];
  const fx = new Map<string, { site: string; id: string; sev: string; cves: string[]; released: string | null; name: string }>();
  for (const row of d.fixlets) {
    const [site, id, sev, cves, released, name] = split(row, 6);
    if (!site || !id) continue;
    fx.set(`${site}/${id}`, { site, id, sev: (sev ?? "").trim(), cves: [...new Set((cves ?? "").toUpperCase().match(/CVE-\d{4}-\d{4,}/g) ?? [])], released: when(released ?? ""), name: (name ?? "").trim() });
  }
  const rel = new Map<string, string[]>();
  for (const row of d.relevant) { const [id, list] = split(row, 2); if (id) rel.set(id.trim(), (list ?? "").split(";;").map((x) => x.trim()).filter(Boolean)); }
  let skipped = 0, stale = 0, unknownSev = 0;
  for (const row of d.computers) {
    const [id, last, os, agent, ips, host, name] = split(row, 7);
    if (!id?.trim()) { skipped++; continue; }
    const ref = `bigfix:${id.trim()}`, lastIso = when((last ?? "").split(";")[0] ?? "");
    const fq = normHost((host ?? "").split(";")[0] || (name ?? "").trim() || null);
    const ip = (ips ?? "").split(";").map((x) => x.trim()).find((x) => isIp(x) && !/^(127\.|169\.254\.|::1$|fe80:)/i.test(x)) ?? null;
    assets.push(emptyAsset({ ref, hostname: fq?.split(".")[0] ?? null, fqdn: fq?.includes(".") ? fq : null, ip, agentId: id.trim(), os: (os ?? "").split(";")[0]?.trim() || null }));
    const current = !!lastIso && lastIso >= cut;
    if (!current) stale++; else fresh.push(ref);
    obs.push(emptyObs({
      type: "configuration", assetRef: ref, sourceId: `${ref}|last-report`, title: `BigFix client not reporting: ${(name ?? "").trim() || id}`,
      description: [lastIso ? `Last report ${lastIso.slice(0, 16).replace("T", " ")} UTC.` : "No report recorded.", (agent ?? "").trim() ? `Client ${agent!.split(";")[0]?.trim()}.` : "", `RAMP's check: the BigFix client reports at least every ${opts.days} days; until it does, its patch results aren't re-checked.`].filter(Boolean).join(" "),
      severity: current ? "info" : "medium", statusOrig: lastIso ? (current ? "reporting" : `no report for over ${opts.days} days`) : "never reported", open: !current,
      detectedAt: now.toISOString(), observedAt: now.toISOString(), lastSeen: lastIso, confidence: lastIso ? "high" : "medium",
      raw: { computer_id: Number(id), last_report: lastIso, agent_version: (agent ?? "").trim() || null },
    }));
    if (!current) continue;
    for (const key of rel.get(id.trim()) ?? []) {
      const f = fx.get(key); if (!f) continue; // not a Fixlet in scope (e.g. no CVEs listed)
      const sev = SEV[f.sev.toLowerCase()] ?? null; if (!sev) unknownSev++;
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${ref}|${f.site}/${f.id}`, title: f.name.slice(0, 300) || `Fixlet ${f.id} (${f.site})`,
        description: `Relevant BigFix Fixlet ${f.id} in site ${f.site}: the patch it deploys is needed on this computer.`, severityOrig: f.sev || null, severity: sev,
        cves: f.cves, pluginId: `${f.site}/${f.id}`, detectedAt: lastIso, observedAt: lastIso, lastSeen: lastIso, statusOrig: "relevant", open: true,
        remediation: `Deploy BigFix Fixlet ${f.id} from ${f.site}.`, raw: { site: f.site, fixlet_id: Number(f.id), source_severity: f.sev || null, source_release: f.released },
      }));
    }
  }
  if (skipped) warn.push(`${skipped} computer row(s) without an id were skipped.`);
  if (stale) warn.push(`${stale} computer(s) haven't reported in ${opts.days} days (or never): flagged, and their patch results left as they were.`);
  if (unknownSev) warn.push(`${unknownSev} relevant Fixlet(s) with a source severity RAMP doesn't map (e.g. Unspecified): severity left unknown.`);
  return { assets, identities: [], obs, coverage: fresh.length ? [{ assetRefs: fresh, scope: "vuln" }] : [], warnings: warn, sourceLabel: label };
}
