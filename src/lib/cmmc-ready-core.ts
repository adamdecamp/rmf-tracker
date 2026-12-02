// CMMC assessment readiness: what a system still lacks before a CMMC assessment (or the self-assessment's submission to
// SPRS), drawn from its plan, scope, latest assessment, the organization's affirming official and CAGE codes, its
// cryptographic inventory, its media sanitization log and its maintenance log. Pure.

export type ReadyFacts = {
  level: 1 | 2 | 3;
  plan: { state: "None" | "Current" | "Due soon" | "Overdue"; due: string | null; documented: number; total: number };
  scope: { total: number; uncategorized: number; gaps: number };
  assessment: { name: string; score: number | null; max: number | null; conditionalMin: number | null; assessed: number; total: number; notMet: number; ineligible: string[]; noEvidence: number } | null;
  official: boolean; cage: boolean;
  crypto: { cui: number; cuiNotValidated: number };
  sanitization: number;
  /** Maintenance log: records, nonlocal sessions without multifactor authentication, and work by people not on the list with no escort. */
  maintenance: { total: number; noMfa: number; unescorted: number };
  /** Role holders, those with no investigation (screening) recorded, and roles held by disabled accounts. Counts only. */
  personnel?: { holders: number; unscreened: number; disabledRoles: number };
};
export type ReadyCheck = { id: string; title: string; cite: string; status: "pass" | "warn" | "fail"; detail: string };

const list = (xs: string[], n = 6) => `${xs.slice(0, n).join(", ")}${xs.length > n ? ` and ${xs.length - n} more` : ""}`;

export function cmmcReadiness(f: ReadyFacts): ReadyCheck[] {
  const out: ReadyCheck[] = [];
  const add = (id: string, title: string, cite: string, status: ReadyCheck["status"], detail: string) => out.push({ id, title, cite, status, detail });
  const a = f.assessment;

  if (f.level >= 2) {
    const p = f.plan;
    if (p.state === "None") add("ssp", "System security plan published", "CA.L2-3.12.4", "fail", "No version of the SP 800-171 plan is published; an assessment cannot be completed without one (32 CFR 170.24).");
    else if (p.state === "Overdue") add("ssp", "System security plan current", "CA.L2-3.12.4", "fail", `The plan was due for its yearly update by ${p.due} (32 CFR 170.4).`);
    else add("ssp", "System security plan current", "CA.L2-3.12.4", p.documented < p.total ? "warn" : p.state === "Due soon" ? "warn" : "pass",
      p.documented < p.total ? `Published, but the working plan has ${p.total - p.documented} of ${p.total} requirements still to complete before the next version.` : p.state === "Due soon" ? `Published; its yearly update is due by ${p.due}.` : "Published and current.");
  }

  if (!f.scope.total) add("scope", "CMMC Assessment Scope documented", "32 CFR 170.19", "fail", "No assets are in the inventory to categorize.");
  else add("scope", "CMMC Assessment Scope documented", "32 CFR 170.19", f.scope.uncategorized || f.scope.gaps ? "warn" : "pass",
    f.scope.uncategorized || f.scope.gaps ? `${f.scope.uncategorized} asset(s) without a category and ${f.scope.gaps} scoping gap(s) on the scope page.` : `All ${f.scope.total} assets categorized, with no gaps.`);

  if (!a) add("assessed", "Requirements assessed", f.level === 1 ? "32 CFR 170.15" : "32 CFR 170.16", "fail", "No assessment of the requirements has been started.");
  else {
    add("assessed", "Every requirement assessed", "32 CFR 170.24", a.assessed < a.total ? "fail" : "pass", a.assessed < a.total ? `${a.total - a.assessed} of ${a.total} requirements have no result in "${a.name}".` : `Every requirement has a result in "${a.name}".`);
    if (f.level === 1) add("met", "Every requirement MET", "32 CFR 170.15(a)", a.notMet ? "fail" : "pass", a.notMet ? `${a.notMet} requirement(s) NOT MET; Level 1 allows no POA&M, so each must be met.` : "Every assessed requirement is MET.");
    else {
      if (a.score !== null && a.max !== null) {
        const min = a.conditionalMin ?? a.max;
        add("score", "Score", "32 CFR 170.24", a.score < min ? "fail" : a.score < a.max ? "warn" : "pass",
          a.score < min ? `${a.score} of ${a.max}; a Conditional status needs at least ${min}.` : a.score < a.max ? `${a.score} of ${a.max}: Conditional, with a POA&M to close out within 180 days.` : `${a.score} of ${a.max}.`);
      }
      add("poam", "NOT MET requirements can be on a POA&M", "32 CFR 170.21", a.ineligible.length ? "fail" : "pass", a.ineligible.length ? `Not permitted on a POA&M: ${list(a.ineligible)}.` : a.notMet ? `All ${a.notMet} NOT MET requirement(s) may be on a POA&M.` : "No requirement is NOT MET.");
    }
    add("evidence", "Evidence linked to each assessed requirement", "32 CFR 170.24(b)", a.noEvidence ? "warn" : "pass", a.noEvidence ? `${a.noEvidence} assessed requirement(s) have no artifact linked as evidence.` : "Every assessed requirement has linked evidence.");
  }

  add("official", "Affirming Official recorded", "32 CFR 170.22", f.official ? "pass" : "fail", f.official ? "Recorded in the CMMC organization defaults." : "Set the Affirming Official under Frameworks (all systems) → CMMC defaults.");
  add("cage", "CAGE codes recorded", "32 CFR 170.16, 170.17", f.cage ? "pass" : "warn", f.cage ? "Recorded." : "Record the CAGE codes for the information systems in the assessment scope.");

  if (f.level >= 2) add("crypto", "FIPS-validated cryptography protects CUI", "SC.L2-3.13.11", f.crypto.cuiNotValidated ? "fail" : f.crypto.cui ? "pass" : "warn",
    f.crypto.cuiNotValidated ? `${f.crypto.cuiNotValidated} cryptographic use(s) protect CUI without FIPS-validated cryptography.` : f.crypto.cui ? `All ${f.crypto.cui} uses protecting CUI are FIPS-validated.` : "No cryptographic use is marked as protecting CUI; record them in the cryptographic inventory.");
  add("sanitization", "Media sanitization documented", f.level === 1 ? "MP.L1-b.1.vii" : "MP.L2-3.8.3", f.sanitization ? "pass" : "warn",
    f.sanitization ? `${f.sanitization} record(s) in the media sanitization log.` : "Nothing in the media sanitization log; record media sanitized or destroyed before disposal or reuse.");
  if (f.level >= 2) {
    const m = f.maintenance;
    const gaps = [m.noMfa && `${m.noMfa} nonlocal session(s) without multifactor authentication (MA.L2-3.7.5)`, m.unescorted && `${m.unescorted} record(s) of work by people not on the authorized list with no escort (MA.L2-3.7.6)`].filter(Boolean) as string[];
    add("maintenance", "Maintenance documented and controlled", "MA.L2-3.7.1, 3.7.5, 3.7.6", gaps.length ? "fail" : m.total ? "pass" : "warn",
      gaps.length ? `The maintenance log shows ${gaps.join(" and ")}.` : m.total ? `${m.total} record(s) in the maintenance log, none with a remote-session or escort gap.` : "Nothing in the maintenance log; record maintenance performed on the system, remote sessions and who escorted visiting maintainers.");
  }
  if (f.level >= 2 && f.personnel) {
    const p = f.personnel;
    const detail = p.disabledRoles
      ? `${p.disabledRoles} role(s) on the system are held by disabled accounts; remove or reassign them (PS.L2-3.9.2).${p.unscreened ? ` Also, ${p.unscreened} role holder(s) have no screening recorded.` : ""}`
      : p.unscreened
        ? `${p.unscreened} of ${p.holders} role holder(s) have no screening (investigation) recorded under Personnel security; record it, or note where screening is documented.`
        : p.holders ? `Every role holder (${p.holders}) has a screening recorded, and no disabled account holds a role.` : "No one holds a role on the system yet.";
    add("personnel", "Personnel screened, and access ended when people leave", "PS.L2-3.9.1, 3.9.2", p.disabledRoles ? "fail" : p.unscreened || !p.holders ? "warn" : "pass", detail);
  }
  return out;
}
