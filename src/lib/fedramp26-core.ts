// FedRAMP Consolidated Rules for 2026 (FedRAMP/rules, bundled unchanged in data/fedramp). Pure.
// Reads the dataset as its AGENTS.md describes it: FRR rules apply by certification type (20x or Rev5), path (Program or
// Agency) and class (A to D), from the shared "all" bucket plus the type's own; class variants are used only when the dataset
// gives one for the class, never copied from another class. Nothing here claims a rule is met.
import { isDate } from "./accred-core.ts";

export type FrType = "Rev5" | "20x";
export type FrPath = "Program" | "Agency";
export type FrClass = "A" | "B" | "C" | "D";
export type FrProfile = { type: FrType; path: FrPath; cls: FrClass };
export const FR_TYPES: readonly FrType[] = ["Rev5", "20x"];
export const FR_PATHS: readonly FrPath[] = ["Program", "Agency"];
export const FR_CLASSES: readonly FrClass[] = ["A", "B", "C", "D"];

type Obj = Record<string, any>;
export type FrData = { info: { title: string; version: string; last_updated: string; default_artifacts?: Obj }; FRD: Obj; FRR: Obj; KSI: Obj; CTL?: Obj };

/** A complete profile from stored values, or null when any part is missing or not in the dataset's vocabulary. */
export function frProfile(type: string, path: string, cls: string): FrProfile | null {
  return (FR_TYPES as readonly string[]).includes(type) && (FR_PATHS as readonly string[]).includes(path) && (FR_CLASSES as readonly string[]).includes(cls)
    ? { type: type as FrType, path: path as FrPath, cls: cls as FrClass } : null;
}

const bucket = (t: FrType) => (t === "20x" ? "20x" : "rev5");

export type FrEffective = { is: string; status: string; obtain?: string; maintain?: string; optionalAdoption?: string; grace?: string; graceUntilNextAssessment?: boolean };
function effective(e: Obj | undefined): FrEffective | null {
  if (!e) return null;
  return { is: String(e.is ?? ""), status: String(e.current_status ?? ""), obtain: e.date?.obtain, maintain: e.date?.maintain, optionalAdoption: e.date?.optional_adoption,
    grace: e.date?.grace?.default, graceUntilNextAssessment: e.date?.grace?.until_next_assessment };
}

export type FrRule = {
  process: string; processName: string; processStatus: string; effective: FrEffective | null;
  bucket: string; subset: string; subsetName: string; id: string; name: string; statement: string; force: string;
  affects: string[]; timeframe: string; controls: string[]; path: string;
  /** Artifacts the rule itself lists (shared and for the profile's type), beyond FedRAMP's default ones. */
  artifacts: string[];
};

const timeframe = (r: Obj) => r.timeframe_num != null && r.timeframe_type ? `${r.timeframe_num} ${r.timeframe_type}`
  : r.timeframe_num_min != null && r.timeframe_type ? `${r.timeframe_num_min} to ${r.timeframe_num_max} ${r.timeframe_type}` : "";

/**
 * The process rules (FRR) for a certification profile. A subset applies when its applicability lists the profile's type,
 * path and class; a rule's own `affects` overrides its subset's. A rule that varies by class contributes only the variant
 * for the profile's class; with none for that class it is left out.
 */
export function frRules(d: FrData, p: FrProfile): FrRule[] {
  const out: FrRule[] = [], b = bucket(p.type), cls = p.cls.toLowerCase();
  for (const [proc, pr] of Object.entries(d.FRR) as [string, Obj][]) {
    const info = pr.info ?? {}, typed = info[b] ?? {};
    const subsets: Obj = { ...(info.subsets ?? {}), ...(typed.subsets ?? {}) };
    const eff = effective(info.effective ?? typed.effective);
    for (const bk of ["all", b]) {
      for (const [sub, rules] of Object.entries((pr.data ?? {})[bk] ?? {}) as [string, Obj][]) {
        const a = subsets[sub]?.applicability;
        if (!a || !a.types?.includes(p.type) || !a.paths?.includes(p.path) || !a.classes?.includes(p.cls)) continue;
        for (const [id, r] of Object.entries(rules) as [string, Obj][]) {
          const v = r.varies_by_class ? r.varies_by_class[cls] : r;
          if (!v || !v.statement) continue;
          out.push({ process: proc, processName: String(info.name ?? proc), processStatus: String(info.status ?? ""), effective: eff, bucket: bk, subset: sub,
            subsetName: String(subsets[sub]?.name ?? sub), id, name: String(r.name ?? ""), statement: String(v.statement), force: String(v.force ?? r.force ?? ""),
            affects: (v.affects ?? r.affects ?? a.affects ?? []) as string[], timeframe: timeframe(v.timeframe_type ? v : r),
            controls: ((v.controls ?? r.controls ?? []) as string[]).map((c) => c.toLowerCase()), path: `FRR.${proc}.data.${bk}.${sub}.${id}`,
            artifacts: (() => { const a: Obj = v.artifacts ?? r.artifacts ?? {}; return [...(a.all ?? []), ...(a[b] ?? [])].map(String); })() });
        }
      }
    }
  }
  return out;
}

export type FrKsi = { theme: string; themeName: string; themeStatus: string; id: string; name: string; statement: string | null; controls: string[]; path: string };

/**
 * Key Security Indicators. With a class, an indicator that varies by class gives that class's statement, or null when the
 * dataset has none for it (shown as such, never borrowed from another class). Without a class, varying ones are null too.
 */
export function frKsis(d: FrData, cls: FrClass | null): FrKsi[] {
  const out: FrKsi[] = [];
  for (const [theme, t] of Object.entries(d.KSI) as [string, Obj][]) {
    for (const [id, i] of Object.entries(t.indicators ?? {}) as [string, Obj][]) {
      const st = i.varies_by_class ? (cls ? i.varies_by_class[cls.toLowerCase()]?.statement ?? null : null) : i.statement ?? null;
      out.push({ theme, themeName: String(t.name ?? theme), themeStatus: String(t.status ?? ""), id, name: String(i.name ?? ""), statement: st,
        controls: ((i.controls ?? []) as string[]).map((c) => c.toLowerCase()), path: `KSI.${theme}.indicators.${id}` });
    }
  }
  return out;
}

/** RAMP's control ID for a CTL key: "AC-06-01" is ac-6.1, "IA-05" is ia-5. */
export const ctlToId = (k: string) => {
  const m = /^([A-Z]{2})-(\d+)(?:-(\d+))?$/.exec(k);
  return m ? `${m[1].toLowerCase()}-${Number(m[2])}${m[3] ? "." + Number(m[3]) : ""}` : null;
};

export type FrCtl = { key: string; parameters: { parameterId: string; value: string }[]; guidance: string[]; byClass: { cls: FrClass; parameters: { parameterId: string; value: string }[]; guidance: string[] }[] };

/** CTL guidance and parameters for a control: the common entries, and each class's variant as published. */
export function frCtl(d: FrData, controlId: string): FrCtl | null {
  for (const fam of Object.values(d.CTL ?? {}) as Obj[]) {
    for (const [k, c] of Object.entries(fam) as [string, Obj][]) {
      if (ctlToId(k) !== controlId) continue;
      const byClass = Object.entries((c.varies_by_class ?? {}) as Obj).map(([cl, v]) => ({ cls: cl.toUpperCase() as FrClass, parameters: v.parameters ?? [], guidance: v.guidance ?? [] }));
      return { key: k, parameters: c.parameters ?? [], guidance: c.guidance ?? [], byClass };
    }
  }
  return null;
}

/** How many of each indicator's mapped controls are on the system (included). A count only: a mapping doesn't show the KSI is met. */
export function ksiCoverage(k: FrKsi[], included: Set<string>) {
  return k.map((x) => ({ ...x, onSystem: x.controls.filter((c) => included.has(c)), missing: x.controls.filter((c) => !included.has(c)) }));
}

/**
 * FedRAMP's parameter values by catalog parameter ID (Rev. 5): every control's common values, and with a class, that
 * class's own values over them. Without a class, values that are published only per class are left out.
 */
export function frParamValues(d: FrData, cls: FrClass | null): Map<string, { value: string; control: string }> {
  const out = new Map<string, { value: string; control: string }>();
  for (const fam of Object.values(d.CTL ?? {}) as Obj[]) {
    for (const [k, c] of Object.entries(fam) as [string, Obj][]) {
      const control = ctlToId(k) ?? k;
      for (const p of (c.parameters ?? []) as { parameterId: string; value: string }[]) out.set(p.parameterId, { value: p.value, control });
      if (cls) for (const p of (c.varies_by_class?.[cls.toLowerCase()]?.parameters ?? []) as { parameterId: string; value: string }[]) out.set(p.parameterId, { value: p.value, control });
    }
  }
  return out;
}

export const FR_RULES_CSV_HEAD = ["Rule", "Name", "Process", "Subset", "Force", "Statement", "Timeframe", "Affects", "Effective", "Obtain by", "Maintain from", "Grace until", "Controls", "Path", "Response", "Explanation", "Verified or accepted by", "Verified on"];
export const frRuleCsvRow = (r: FrRule, x?: FrResponse) => [r.id, r.name, `${r.process} ${r.processName}`, `${r.subset} ${r.subsetName}`, r.force, r.statement, r.timeframe, r.affects.join("; "),
  r.effective?.is ?? "", r.effective?.obtain ?? "", r.effective?.maintain ?? "", r.effective?.grace ? `${r.effective.grace}${r.effective.graceUntilNextAssessment ? " or the next assessment" : ""}` : "", r.controls.join("; "), r.path,
  x?.stance ?? "", x?.explanation ?? "", x?.verified_by ?? "", x?.verified_on ?? ""];

/* ---------- Responses: how a system handles each rule and KSI ---------- */

export type FrKind = "FRR" | "KSI";
export const FR_STANCES: Record<FrKind, readonly string[]> = { FRR: ["Followed", "Not followed"], KSI: ["Demonstrated", "Not demonstrated"] };
/** Evidence recorded with a KSI response: an artifact in RAMP, or evidence held elsewhere (with its URL). */
export type FrEvidence = { type: string; artifact_id?: number; description?: string; location?: string; date?: string };
export type FrResponse = { kind: FrKind; item_id: string; stance: string; explanation: string; cycle: string; verified_by: string; verified_on: string | null; release: string; updated_at?: string | null;
  tests?: string[]; evidence?: FrEvidence[] };

/** A problem with KSI tests and evidence, or null. The types are the SDR schema's evidence types. */
export function frEvidenceProblem(ev: FrEvidence[], types: readonly string[]): string | null {
  for (const e of ev) {
    if (!types.includes(e.type)) return `Choose an evidence type (${types.join(", ")}).`;
    if (!e.artifact_id && !(e.description ?? "").trim()) return "Describe each piece of evidence held outside RAMP.";
    if (e.location && !/^https?:\/\/[^\s]+$/i.test(e.location)) return "An evidence location must be a full URL.";
    if (e.date && !isDate(e.date)) return "Enter the evidence date as a date.";
  }
  return null;
}

/** A problem with a response, or null. FedRAMP's default artifacts ask for an explanation either way. */
export function frResponseProblem(r: Pick<FrResponse, "kind" | "stance" | "explanation" | "verified_by" | "verified_on">): string | null {
  if (r.kind !== "FRR" && r.kind !== "KSI") return "Unknown kind.";
  if (r.stance && !FR_STANCES[r.kind].includes(r.stance)) return "Unknown stance.";
  const pos = r.stance === FR_STANCES[r.kind][0];
  if (r.stance && !r.explanation.trim()) return pos
    ? (r.kind === "FRR" ? "Explain how the rule is followed." : "Explain the measures that demonstrate the indicator.")
    : "Explain the reason and the resulting risk to customers.";
  if (r.verified_on && !isDate(r.verified_on)) return "Verified on: enter a date.";
  if (r.verified_on && !r.verified_by.trim()) return "Name who verified it or accepted the reason.";
  if (!r.stance && (r.explanation.trim() || r.verified_by.trim())) return "Choose a stance for this explanation.";
  return null;
}

const key = (kind: FrKind, id: string) => `${kind}:${id}`;
export const frResponseMap = (rs: FrResponse[]) => new Map(rs.map((r) => [key(r.kind, r.item_id), r]));
export const frResponseFor = (m: Map<string, FrResponse>, kind: FrKind, id: string) => m.get(key(kind, id));

/**
 * Where the responses stand for the rules that apply to providers (and, for 20x, the KSIs). What is recorded is the system
 * team's account, not FedRAMP's or an assessor's finding.
 */
export function frStanding(rules: FrRule[], ksis: FrKsi[] | null, m: Map<string, FrResponse>) {
  const prov = rules.filter((r) => r.affects.includes("Providers"));
  const must = (r: FrRule) => r.force === "MUST" || r.force === "MUST NOT";
  const rr = (r: FrRule) => frResponseFor(m, "FRR", r.id);
  const kk = (k: FrKsi) => frResponseFor(m, "KSI", k.id);
  const ks = (ksis ?? []).filter((k) => k.statement);
  return {
    rules: prov.length, rulesRecorded: prov.filter((r) => rr(r)?.stance).length,
    mustUnrecorded: prov.filter((r) => must(r) && !rr(r)?.stance).map((r) => r.id),
    mustNotFollowed: prov.filter((r) => must(r) && rr(r)?.stance === "Not followed").map((r) => ({ id: r.id, accepted: !!rr(r)!.verified_by.trim() })),
    unverified: prov.filter((r) => rr(r)?.stance && !rr(r)!.verified_by.trim()).length,
    ksis: ks.length, ksisRecorded: ks.filter((k) => kk(k)?.stance).length,
    ksisNotDemonstrated: ks.filter((k) => kk(k)?.stance === "Not demonstrated").map((k) => k.id),
  };
}

/** FedRAMP's latest published rules release, from GitHub's releases API (GET /repos/FedRAMP/rules/releases/latest). */
export const FR26_LATEST_URL = "https://api.github.com/repos/FedRAMP/rules/releases/latest";
export type FrRelease = { tag: string; published: string | null; url: string | null };

/** Read the API's answer: tag_name, published_at, html_url. Drafts and prereleases aren't "latest" in GitHub's sense. */
export function parseLatestRelease(text: string): FrRelease {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text); } catch { throw new Error("GitHub's answer wasn't JSON."); }
  const tag = typeof j.tag_name === "string" ? j.tag_name.trim() : "";
  if (!/^\d{4}\.\d{2}\.\d{2}\.\d{2}$/.test(tag)) throw new Error(`Unexpected release tag "${tag.slice(0, 40)}".`);
  return { tag, published: typeof j.published_at === "string" ? j.published_at : null, url: typeof j.html_url === "string" && j.html_url.startsWith("https://github.com/FedRAMP/rules/") ? j.html_url : null };
}

/** How the bundled release compares with the latest: tags are dates with a sequence, so they compare as text. */
export const releaseState = (bundled: string, latest: string | null) => (!latest ? "unknown" : latest > bundled ? "newer" : latest === bundled ? "current" : "older") as "unknown" | "newer" | "current" | "older";
