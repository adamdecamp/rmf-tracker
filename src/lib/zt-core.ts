// Pure Zero Trust roll-up logic, matching the ZT Control Compliance Mapper method.
// C Compliant · P Partial · N Non-compliant · A N/A · X Not assessed · Z No control mapping · M Not in system

export type ZtStatus = "C" | "P" | "N" | "A" | "X" | "Z" | "M";
export type ZtMode = "standard" | "strict" | "threshold";

export const ZT_LABEL: Record<ZtStatus, string> = {
  C: "Compliant", P: "Partial", N: "Non-compliant", A: "N/A", X: "Not assessed", Z: "No control mapping", M: "Not in system",
};

/** Assessment result overrides implementation status, as in the mapper. */
export function ztFromControl(r: { included: number; impl_status: string; assess_status: string; inherited_status?: string | null; inherited_assess?: string | null }): ZtStatus {
  if (!r.included) return "A";
  const assess = r.inherited_assess ?? r.assess_status;
  if (assess === "Satisfied") return "C";
  if (assess === "Other Than Satisfied") return "N";
  if (assess === "Not Applicable") return "A";
  const impl = r.inherited_status ?? r.impl_status;
  switch (impl) {
    case "Implemented":
    case "Alternative Implementation":
      return "C";
    case "Partially Implemented":
    case "Planned":
      return "P";
    case "Not Implemented":
      return "N";
    case "Not Applicable":
      return "A";
    default:
      return "X";
  }
}

export function rollup(list: ZtStatus[], mode: ZtMode, T: number): ZtStatus {
  let c = 0, p = 0, n = 0;
  for (const s of list) { if (s === "C") c++; else if (s === "P") p++; else if (s === "N") n++; }
  const a = c + p + n;
  if (!a) return "X";
  if (mode === "strict") return n ? "N" : c === a ? "C" : "P";
  if (mode === "threshold") { const sc = ((c + 0.5 * p) / a) * 100; return sc >= T ? "C" : sc === 0 ? "N" : "P"; }
  if (c === a) return "C";
  if (n === a) return "N";
  return "P";
}

/** (C + ½P) ÷ items with a mapping that are not N/A. Not assessed counts as 0. */
export function readiness(sts: ZtStatus[]): number | null {
  const d = sts.filter((s) => s !== "Z" && s !== "A");
  if (!d.length) return null;
  return Math.round((d.reduce((a, s) => a + (s === "C" ? 1 : s === "P" ? 0.5 : 0), 0) / d.length) * 1000) / 10;
}

export const tally = (sts: ZtStatus[]) => {
  const t: Record<ZtStatus, number> = { C: 0, P: 0, N: 0, A: 0, X: 0, Z: 0, M: 0 };
  sts.forEach((s) => t[s]++);
  return t;
};

type Act = { id: string; level: string; pillar: string; capId: string; controls: string[] };
type Data = { acts: Act[]; preds: Record<string, { pred: string[] }> };

function actStatus(a: Act, cs: (ztId: string) => ZtStatus, mode: ZtMode, T: number): { st: ZtStatus; cnt: ReturnType<typeof tally>; coverage: number | null } {
  if (!a.controls.length) return { st: "Z", cnt: tally([]), coverage: null };
  const sts = a.controls.map(cs), cnt = tally(sts);
  let st = rollup(sts, mode, T);
  if (st === "X" && cnt.A > 0 && cnt.A === a.controls.length - cnt.M) st = "A";
  return { st, cnt, coverage: Math.round(((a.controls.length - cnt.M) / a.controls.length) * 100) };
}

/** One level's readiness (as ztRollup(...).levels[level].ready), without rolling up the other levels, capabilities and pillars. */
export function levelReadiness(d: Data, cs: (ztId: string) => ZtStatus, level: string, mode: ZtMode, T: number): number | null {
  const sts = d.acts.filter((a) => a.level === level).map((a) => actStatus(a, cs, mode, T).st);
  return sts.length ? readiness(sts) : null;
}

export function ztRollup(d: Data, cs: (ztId: string) => ZtStatus, mode: ZtMode, T: number) {
  const acts: Record<string, { st: ZtStatus; cnt: ReturnType<typeof tally>; coverage: number | null }> = {};
  for (const a of d.acts) acts[a.id] = actStatus(a, cs, mode, T);
  const group = (f: (a: Act) => string) => {
    const o: Record<string, { st: ZtStatus; ids: string[]; t: ReturnType<typeof tally>; ready: number | null }> = {};
    const ids: Record<string, string[]> = {};
    d.acts.forEach((a) => (ids[f(a)] ??= []).push(a.id));
    for (const [k, list] of Object.entries(ids)) {
      const sts = list.flatMap((i) => acts[i]?.st ?? []); // every id in list is a key of acts
      o[k] = { st: sts.every((s) => s === "Z") ? "Z" : rollup(sts, mode, T), ids: list, t: tally(sts), ready: readiness(sts) };
    }
    return o;
  };
  const closure = (id: string, seen = new Set<string>()) => {
    for (const x of d.preds[id]?.pred ?? []) if (!seen.has(x)) { seen.add(x); closure(x, seen); }
    return seen;
  };
  const byId = new Map(d.acts.map((a) => [a.id, a]));
  const blocked = d.acts
    .filter((a) => a.level === "Advanced")
    .map((a) => ({ id: a.id, gaps: [...closure(a.id)].filter((i) => byId.get(i)?.level === "Target" && acts[i]?.st !== "C") }))
    .filter((x) => x.gaps.length);
  return { acts, caps: group((a) => a.capId), pillars: group((a) => a.pillar), levels: group((a) => a.level), blocked };
}
