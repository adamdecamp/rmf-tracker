import "server-only";
import { all, get } from "./db";
import { pairsFor } from "./crosswalks";
import { canView, type User } from "./auth";
import { bundledReferences } from "./profiles";
import { CROSSWALK, resolve, type RefRow } from "./crosswalk-core";

export type Related = { profile: string; edition: string; req_ref: string; result: string; assessment_id: number; assessment: string; status: string; via: string };

/**
 * For each requirement of an assessment, the results recorded for the same scope (the same system, or the
 * organization) against related requirements in other frameworks: through NIST's CSF 2.0 informative references,
 * from CSF 2.0 to ISO/IEC 27001:2022, PCI DSS, CIS Controls, CSA CCM and CSF 1.1, and back. The latest assessment of
 * each related profile is used. Context for the assessor only: it never sets a result.
 */
export function relatedResults(u: User, a: { id: number; profile_id: number; system_id: number | null; family: string; edition: string }): Map<string, Related[]> {
  const out = new Map<string, Related[]>();
  if (a.system_id && !canView(u, a.system_id)) return out;
  const ref = bundledReferences().find((x) => x.intact && x.family === "nist-csf" && x.edition === "2.0") ?? { rows: [] as RefRow[] };
  const profiles = all<{ id: number; family: string; edition: string; title: string }>("SELECT id, family, edition, title FROM profiles WHERE id <> ?", a.profile_id);
  const reqsOf = (pid: number) => all<{ ref: string }>("SELECT ref FROM profile_reqs WHERE profile_id = ? AND kind <> 'Domain'", pid).map((r) => r.ref);
  // The latest assessment of a profile for the same scope, with its results.
  const latest = (pid: number) => {
    const x = all<{ id: number; name: string; status: string }>("SELECT id, name, status FROM profile_assessments WHERE profile_id = ? AND system_id IS ? ORDER BY COALESCE(completed_at, created_at) DESC, id DESC LIMIT 1", pid, a.system_id)[0];
    if (!x) return null;
    return { ...x, results: new Map(all<{ req_ref: string; result: string }>("SELECT req_ref, result FROM profile_results WHERE assessment_id = ? AND result <> 'Not assessed'", x.id).map((r) => [r.req_ref, r.result])) };
  };
  const push = (req: string, r: Related) => { const l = out.get(req) ?? out.set(req, []).get(req)!; if (!l.some((y) => y.assessment_id === r.assessment_id && y.req_ref === r.req_ref)) l.push(r); };
  // Crosswalks the customer imported: the latest assessment of the other profile, same scope.
  for (const x of pairsFor(a.profile_id)) {
    const o = get<{ title: string; edition: string }>("SELECT title, edition FROM profiles WHERE id = ?", x.other)!;
    const l = latest(x.other); if (!l || !l.results.size) continue;
    for (const p of x.pairs) { const res = l.results.get(p.theirs); if (res) push(p.mine, { profile: o.title, edition: o.edition, req_ref: p.theirs, result: res, assessment_id: l.id, assessment: l.name, status: l.status, via: `crosswalk "${x.title}"` }); }
  }
  const rows: RefRow[] = ref.rows;
  if (a.family === "nist-csf" && a.edition === "2.0") {
    for (const src of CROSSWALK) {
      for (const p of profiles.filter((p) => p.family === src.family && (!src.edition || src.edition(p.edition)))) {
        const l = latest(p.id); if (!l || !l.results.size) continue;
        const refs = reqsOf(p.id);
        for (const row of rows.filter((x) => x.source === src.source))
          for (const r of resolve(src.items(row.ref), refs)) { const res = l.results.get(r); if (res) push(row.sub, { profile: p.title, edition: p.edition, req_ref: r, result: res, assessment_id: l.id, assessment: l.name, status: l.status, via: `${src.source} ${row.ref}` }); }
      }
    }
  } else {
    const srcs = CROSSWALK.filter((s) => s.family === a.family && (!s.edition || s.edition(a.edition)));
    const csf = profiles.find((p) => p.family === "nist-csf" && p.edition === "2.0");
    if (!srcs.length || !csf) return out;
    const l = latest(csf.id); if (!l || !l.results.size) return out;
    const mine = reqsOf(a.profile_id);
    for (const src of srcs) for (const row of rows.filter((x) => x.source === src.source)) {
      const res = l.results.get(row.sub); if (!res) continue;
      for (const r of resolve(src.items(row.ref), mine)) push(r, { profile: csf.title, edition: csf.edition, req_ref: row.sub, result: res, assessment_id: l.id, assessment: l.name, status: l.status, via: `${src.source} ${row.ref}` });
    }
  }
  return out;
}

/**
 * Results of a completed CSF 1.1 assessment, as "previously" notes for a new CSF 2.0 assessment of the same scope:
 * each CSF 2.0 Subcategory gets the results of the CSF 1.1 Subcategories NIST lists for it. Reference only; nothing is
 * copied as a result.
 */
export function csf11Previously(sourceAssessmentId: number): Map<string, string> {
  const ref = bundledReferences().find((x) => x.intact && x.family === "nist-csf" && x.edition === "2.0");
  const out = new Map<string, string>();
  if (!ref) return out;
  const res = new Map(all<{ req_ref: string; result: string }>("SELECT req_ref, result FROM profile_results WHERE assessment_id = ? AND result <> 'Not assessed'", sourceAssessmentId).map((r) => [r.req_ref, r.result]));
  const by = new Map<string, string[]>();
  for (const row of ref.rows.filter((x) => x.source === "CSF v1.1")) {
    const r = res.get(row.ref); if (!r) continue;
    const l = by.get(row.sub) ?? by.set(row.sub, []).get(row.sub)!;
    const t = `${row.ref}: ${r}`; if (!l.includes(t)) l.push(t);
  }
  for (const [sub, l] of by) out.set(sub, `CSF 1.1 ${l.join("; ")}`.slice(0, 500));
  return out;
}
