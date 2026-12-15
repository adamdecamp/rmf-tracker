// Read an OSCAL system security plan (JSON, OSCAL 1.0 or 1.1) and plan what it would change in a system. Pure.
// Reads: system-characteristics (name, short name, description, security impact level, authorization boundary) and
// control-implementation.implemented-requirements (control-id, set-parameters, responsible roles, control origination,
// and by-components on the requirement or its statements, with implementation status as an object (1.1) or prop (1.0)).

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Placeholder text tools write because OSCAL requires a description (this app's export uses the first). */
const PLACEHOLDER = /^(implementation not yet documented|not documented|tbd|to be determined|n\/?a)\.?$/i;
const desc = (v: unknown) => { const d = str(v); return PLACEHOLDER.test(d) ? "" : d; };

const STATE: Record<string, string> = { implemented: "Implemented", partial: "Partially Implemented", planned: "Planned", alternative: "Alternative Implementation", "not-applicable": "Not Applicable" };
const RANK = ["Planned", "Partially Implemented", "Alternative Implementation", "Implemented", "Not Applicable"];
const LEVEL = (v: string) => { const m = v.toLowerCase().match(/(low|moderate|high)$/); return m?.[1] ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : null; };

export type SspControl = { id: string; status: string | null; statement: string; responsible: string; controlType: string | null; params: Record<string, string> };
/** An OSCAL metadata location: where the system runs. */
export type SspLocation = { title: string; address: string; remarks: string };
/** An information type from system-information: its SP 800-60 code when the SSP gives one, and the selected levels. */
export type SspInfoType = { title: string; code: string | null; conf: string; integ: string; avail: string; justification: string };
export type ParsedSsp = { infoTypes?: SspInfoType[]; locations?: SspLocation[]; title: string; systemName: string; shortName: string; description: string; boundary: string; cia: [string, string, string] | null; revision: "rev4" | "rev5" | null; oscalVersion: string; controls: SspControl[]; warnings: string[] };

function stateOf(bc: J): string | null {
  const st = str(obj(bc["implementation-status"]).state);
  if (st) return STATE[st] ?? null;
  const p = arr(bc.props).find((x) => str(x.name) === "implementation-status");
  return p ? STATE[str(p.value)] ?? null : null;
}

export function parseSsp(json: unknown): ParsedSsp {
  const root = obj(obj(json)["system-security-plan"]);
  if (!Object.keys(root).length) throw new Error('Not an OSCAL system security plan: there is no "system-security-plan" object. XML and YAML SSPs need converting to JSON first.');
  const md = obj(root.metadata), sc = obj(root["system-characteristics"]), ci = obj(root["control-implementation"]);
  const warnings: string[] = [];
  const href = str(obj(root["import-profile"]).href).toLowerCase();
  const revision = /rev[-_ ]?4|rev4/.test(href) ? "rev4" : /rev[-_ ]?5|rev5/.test(href) ? "rev5" : null;
  if (!revision) warnings.push("The SSP's import-profile does not say whether it is Rev. 4 or Rev. 5; controls are matched to this system's revision.");
  const sil = obj(sc["security-impact-level"]);
  const lv = ["security-objective-confidentiality", "security-objective-integrity", "security-objective-availability"].map((k) => LEVEL(str(sil[k])));
  const controls: SspControl[] = [];
  for (const ir of arr(ci["implemented-requirements"])) {
    const id = str(ir["control-id"]).toLowerCase();
    if (!/^[a-z]{2}-\d+(\.\d+)?$/.test(id)) { if (id) warnings.push(`Skipped "${id}": not an SP 800-53 control ID.`); continue; }
    const parts: string[] = [], states: string[] = [];
    for (const bc of arr(ir["by-components"])) { const d = desc(bc.description); if (d) parts.push(d); const s = stateOf(bc); if (s) states.push(s); }
    for (const st of arr(ir.statements)) for (const bc of arr(st["by-components"])) {
      const d = desc(bc.description); if (d) parts.push(`${str(st["statement-id"]) || "statement"}: ${d}`);
      const s = stateOf(bc); if (s) states.push(s);
    }
    const reqState = stateOf(ir);
    if (reqState) states.push(reqState);
    // Several components: the control is only as far along as its least-implemented part (N/A only when all are N/A).
    const applicable = states.filter((s) => s !== "Not Applicable");
    const status = !states.length ? null : applicable.length ? (applicable.sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] ?? null) : "Not Applicable";
    const roles = arr(ir["responsible-roles"]).map((r) => str(r["role-id"])).filter(Boolean);
    const fromRemarks = str(ir.remarks).match(/^Responsible role:\s*(.+)$/im)?.[1]?.trim() ?? "";
    const orig = str(arr(ir.props).find((p) => str(p.name) === "control-origination")?.value);
    const controlType = /inherited/.test(orig) ? "Common" : /hybrid|shared/.test(orig) ? "Hybrid" : orig ? "System-Specific" : null;
    const params: Record<string, string> = {};
    for (const sp of arr(ir["set-parameters"])) { const pid = str(sp["param-id"]); const vals = Array.isArray(sp.values) ? (sp.values as unknown[]).map(str).filter(Boolean) : []; if (pid && vals.length) params[pid] = vals.join("; "); }
    controls.push({ id, status, statement: parts.join("\n\n").slice(0, 8000), responsible: (fromRemarks || roles.join(", ")).slice(0, 300), controlType, params });
  }
  if (!controls.length) warnings.push("The SSP has no implemented requirements.");
  const locations: SspLocation[] = arr(md.locations).map((l) => {
    const a = obj(l.address);
    const lines = Array.isArray(a["addr-lines"]) ? (a["addr-lines"] as unknown[]).map(str).filter(Boolean) : [];
    const address = [...lines, str(a.city), str(a.state), str(a["postal-code"]), str(a.country)].filter(Boolean).join(", ");
    return { title: str(l.title) || lines[0] || "", address, remarks: str(l.remarks) };
  }).filter((l) => l.title);
  // Information types: SP 800-60 codes from categorizations whose system is SP 800-60 Vol. 2 Rev. 1 (OSCAL's identifier).
  const infoTypes: SspInfoType[] = [];
  for (const it of arr(obj(sc["system-information"])["information-types"])) {
    const ids = arr(it.categorizations).filter((c) => /NIST\.SP\.800-60v2r1$/i.test(str(c.system))).flatMap((c) => (Array.isArray(c["information-type-ids"]) ? (c["information-type-ids"] as unknown[]).map(str) : []));
    const code = ids.find((x) => /^[CD]\.\d+(\.\d+)+$/.test(x)) ?? null;
    const lvl = (k: string) => { const o = obj(it[k]); return LEVEL(str(o.selected)) ?? LEVEL(str(o.base)); };
    const [c, i, a] = ["confidentiality-impact", "integrity-impact", "availability-impact"].map(lvl);
    const just = ["confidentiality-impact", "integrity-impact", "availability-impact"].map((k) => str(obj(it[k])["adjustment-justification"])).filter(Boolean);
    if (!c || !i || !a) { if (str(it.title)) warnings.push(`Information type "${str(it.title)}" has no Low, Moderate or High levels; skipped.`); continue; }
    infoTypes.push({ title: str(it.title), code, conf: c, integ: i, avail: a, justification: [...new Set(just)].join(" ").slice(0, 2000) });
  }
  return {
    infoTypes, locations,
    title: str(md.title), systemName: str(sc["system-name"]), shortName: str(sc["system-name-short"]), description: str(sc.description).slice(0, 8000),
    boundary: desc(obj(sc["authorization-boundary"]).description).slice(0, 8000),
    cia: lv.every(Boolean) ? (lv as [string, string, string]) : null, revision, oscalVersion: str(md["oscal-version"]), controls, warnings,
  };
}

export type LocalRow = { control_id: string; included: number; impl_status: string; impl_statement: string; responsible_role: string; control_type: string; inherited_from: number | null; param_values: string };
export type SspChange = { field: "impl_status" | "impl_statement" | "responsible_role" | "control_type" | "param_values"; from: string; to: string };
export type SspPlanRow = { id: string; action: "Update" | "Same" | "Add" | "Skipped" | "Unknown"; changes: SspChange[]; reason?: string; control: SspControl };

/** Compare the SSP's controls with this system's. "fill" sets only empty local fields (Planned counts as empty); "overwrite" takes the SSP's. */
export function sspPlan(ssp: SspControl[], local: LocalRow[], known: Set<string>, mode: "fill" | "overwrite"): SspPlanRow[] {
  const byId = new Map(local.map((r) => [r.control_id, r]));
  return ssp.map((c): SspPlanRow => {
    if (!known.has(c.id)) return { id: c.id, action: "Unknown", changes: [], reason: "Not in this system's control catalog.", control: c };
    const l = byId.get(c.id);
    if (!l) return { id: c.id, action: "Add", changes: [], reason: "Not selected here; importing selects it.", control: c };
    if (!l.included) return { id: c.id, action: "Skipped", changes: [], reason: "Tailored out of this system's baseline.", control: c };
    if (l.control_type === "Common" && l.inherited_from) return { id: c.id, action: "Skipped", changes: [], reason: "Inherited from a common control provider tracked here.", control: c };
    const changes: SspChange[] = [];
    const set = (field: SspChange["field"], from: string, to: string | null, empty: boolean) => { if (to != null && to !== "" && to !== from && (mode === "overwrite" || empty)) changes.push({ field, from, to }); };
    set("impl_status", l.impl_status, c.status, l.impl_status === "Planned");
    set("impl_statement", l.impl_statement, c.statement, !l.impl_statement.trim());
    set("responsible_role", l.responsible_role, c.responsible, !l.responsible_role.trim());
    set("control_type", l.control_type, c.controlType, l.control_type === "System-Specific");
    const have: Record<string, string> = JSON.parse(l.param_values || "{}");
    const merged = { ...have };
    for (const [k, v] of Object.entries(c.params)) if (mode === "overwrite" || !have[k]) merged[k] = v;
    if (JSON.stringify(merged) !== JSON.stringify(have)) changes.push({ field: "param_values", from: JSON.stringify(have), to: JSON.stringify(merged) });
    return { id: c.id, action: changes.length ? "Update" : "Same", changes, control: c };
  });
}
