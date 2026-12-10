import "server-only";
import { all } from "./db";
import { fwAssessments, fwView, systemStandings, fwDefaults } from "./frameworks";
import { SATISFIED_BY, conditionalMin, poamProblem, target } from "./frameworks-core";
import { scopePicture } from "./cmmc-scope";
import { sspPicture, latestSsp } from "./ssp171";
import { sspDue } from "./ssp171-core";
import { cryptoItems } from "./crypto";
import { isValidated } from "./crypto-core";
import { cmmcReadiness, type ReadyFacts } from "./cmmc-ready-core";
import { maintenancePicture } from "./maintenance";
import { systemPersonnel, disabledRoleHolders } from "./personnel";
export * from "./cmmc-ready-core";

/**
 * Readiness for the highest CMMC level the system must meet, from its latest assessment toward that level (or one that
 * satisfies it). Null when the system has no CMMC requirement.
 */
export function cmmcReadinessFor(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const req = systemStandings(systemId, today).map((r) => target(r.target)).filter((t) => t?.level).sort((a, b) => b!.level! - a!.level! || (b!.who === "C3PAO" ? 1 : 0) - (a!.who === "C3PAO" ? 1 : 0))[0];
  if (!req) return null;
  const level = req.level as 1 | 2 | 3;
  const by = SATISFIED_BY[req.id] ?? [req.id];
  const a = fwAssessments(systemId).find((x) => by.includes(x.target));
  let assessment: ReadyFacts["assessment"] = null;
  if (a) {
    const v = fwView(a, today);
    const assessed = v.reqs.filter((r) => v.ent.get(r.id)?.result);
    const notMet = v.reqs.filter((r) => v.ent.get(r.id)?.result === "NOT MET");
    assessment = {
      name: a.name, score: v.score.score, max: v.score.max, conditionalMin: v.score.max && level > 1 ? conditionalMin(v.score.max) : null,
      assessed: assessed.length, total: v.reqs.length, notMet: notMet.length,
      ineligible: level > 1 ? notMet.filter((r) => poamProblem(r, v.ent.get(r.id), v.t)).map((r) => r.id) : [],
      noEvidence: assessed.filter((r) => !(JSON.parse(v.res.get(r.id)?.artifact_ids || "[]") as number[]).length).length,
    };
  }
  const plan = sspPicture(systemId, "r2").c, latest = latestSsp(systemId, "r2"), due = sspDue(latest, today);
  const sc = scopePicture(systemId);
  const d = fwDefaults();
  const crypto = cryptoItems(systemId).filter((c) => c.status === "In use" && c.protects_cui);
  const facts: ReadyFacts = {
    level, plan: { state: due.state, due: due.due, documented: plan.documented, total: plan.total },
    scope: { total: sc.summary.total, uncategorized: sc.summary.uncategorized, gaps: sc.gaps.length }, assessment,
    official: !!d.official.trim(), cage: !!(a?.cage_codes?.trim() || d.cage_codes.trim()),
    // A module whose CMVP certificate was revoked no longer counts as validated (as the cryptographic inventory says).
    crypto: { cui: crypto.length, cuiNotValidated: crypto.filter((c) => !isValidated(c.validation) || c.cert_status === "Revoked").length },
    sanitization: all<{ n: number }>("SELECT COUNT(*) AS n FROM media_sanitization WHERE system_id = ?", systemId)[0]?.n ?? 0,
    personnel: (() => { const p = systemPersonnel(systemId); return { holders: p.rows.length, unscreened: p.rows.filter((r) => !r.rec?.investigation).length, disabledRoles: disabledRoleHolders(systemId).length }; })(),
    maintenance: (() => { const m = maintenancePicture(systemId).summary; return { total: m.total, noMfa: m.noMfa, unescorted: m.unescorted }; })(),
  };
  const checks = cmmcReadiness(facts);
  return { target: req, assessment: a ?? null, checks, failing: checks.filter((c) => c.status === "fail").length, warnings: checks.filter((c) => c.status === "warn").length };
}
