// FedRAMP Consolidated Rules for 2026 (FedRAMP/rules, bundled unchanged in data/fedramp). Pure.
// Reads the dataset as its AGENTS.md describes it: FRR rules apply by certification type (20x or Rev5), path (Program or
// Agency) and class (A to D), from the shared "all" bucket plus the type's own; class variants are used only when the dataset
// gives one for the class, never copied from another class. Nothing here claims a rule is met.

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
            controls: ((v.controls ?? r.controls ?? []) as string[]).map((c) => c.toLowerCase()), path: `FRR.${proc}.data.${bk}.${sub}.${id}` });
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

export const FR_RULES_CSV_HEAD = ["Rule", "Name", "Process", "Subset", "Force", "Statement", "Timeframe", "Affects", "Effective", "Obtain by", "Maintain from", "Grace until", "Controls", "Path"];
export const frRuleCsvRow = (r: FrRule) => [r.id, r.name, `${r.process} ${r.processName}`, `${r.subset} ${r.subsetName}`, r.force, r.statement, r.timeframe, r.affects.join("; "),
  r.effective?.is ?? "", r.effective?.obtain ?? "", r.effective?.maintain ?? "", r.effective?.grace ? `${r.effective.grace}${r.effective.graceUntilNextAssessment ? " or the next assessment" : ""}` : "", r.controls.join("; "), r.path];
