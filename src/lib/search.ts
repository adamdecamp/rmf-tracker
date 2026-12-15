import { enabledModules, searchOn } from "./modules";
import "server-only";
import { all } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { matchClause, snippet } from "./search-core";
import { linkFor as commentLink, labelFor as commentLabel, type Entity } from "./comments";
import { reqs } from "./frameworks";
import { SET_NAMES, target as fwTarget, type SetId } from "./frameworks-core";
export * from "./search-core";

export const PER_GROUP = 25;

export type Hit = { title: string; text: string; href: string; system: string | null; meta?: string | undefined };
export type Group = { key: string; label: string; hits: Hit[]; more: boolean };

type Source = {
  key: string; label: string;
  /** FROM/JOIN clause; must expose the system as s (id, name, acronym) unless `org` is set. */
  from: string; columns: string[]; select: string; where?: string; order: string; org?: boolean;
  hit: (r: Record<string, unknown>, terms: string[]) => Hit;
};

const str = (v: unknown) => (v == null ? "" : String(v));
const sysName = (r: Record<string, unknown>) => (r.acronym ? `${str(r.sys_name)} (${str(r.acronym)})` : str(r.sys_name));

const SOURCES: Source[] = [
  { key: "systems", label: "Systems", from: "systems s", columns: ["s.name", "s.acronym", "s.description", "s.mission", "s.emass_system_id"], select: "s.id, s.name AS sys_name, s.acronym, s.description, s.disposed_at, s.emass_system_id", order: "s.name",
    hit: (r, t) => ({ title: sysName(r), text: snippet(str(r.description), t), href: `/systems/${r.id}`, system: null, meta: r.disposed_at ? "Decommissioned" : r.emass_system_id ? `eMASS ${str(r.emass_system_id)}` : undefined }) },
  { key: "registration", label: "Registration identifiers", from: "registrations x JOIN systems s ON s.id = x.system_id",
    columns: ["x.ditpr_id", "x.inventory_id", "x.hva_id", "x.connection_ref", "x.cssp_provider", "x.dod_component", "x.cloud_provider"],
    select: "x.system_id, x.ditpr_id, x.inventory_id, x.hva_id, x.connection_ref, x.cssp_provider, x.cloud_provider, s.name AS sys_name, s.acronym", order: "s.name",
    hit: (r) => ({ title: sysName(r), text: [r.ditpr_id && `DITPR ${str(r.ditpr_id)}`, r.inventory_id && `Inventory ${str(r.inventory_id)}`, r.hva_id && `HVA ${str(r.hva_id)}`, r.connection_ref && `DISN ${str(r.connection_ref)}`, r.cssp_provider && `CSSP ${str(r.cssp_provider)}`, r.cloud_provider && str(r.cloud_provider)].filter(Boolean).join(" · "), href: `/systems/${r.system_id}/prepare#registration`, system: sysName(r), meta: "Registration profile" }) },
  { key: "controls", label: "Control implementations", from: "system_controls sc JOIN controls c ON c.id = sc.control_id JOIN systems s ON s.id = sc.system_id", where: "sc.included = 1",
    columns: ["c.label", "c.title", "sc.impl_statement", "sc.responsible_role"], select: "sc.system_id, sc.control_id, c.label, c.title, sc.impl_statement, sc.impl_status, s.name AS sys_name, s.acronym", order: "s.name, c.sort_id",
    hit: (r, t) => ({ title: `${str(r.label)} ${str(r.title)}`, text: snippet(str(r.impl_statement), t), href: `/systems/${r.system_id}/controls/${r.control_id}`, system: sysName(r), meta: str(r.impl_status) }) },
  { key: "poam", label: "POA&M items", from: "poam_items p JOIN systems s ON s.id = p.system_id", columns: ["p.weakness", "p.description", "p.remediation_plan", "p.poc", "p.source"],
    select: "p.id, p.system_id, p.weakness, p.description, p.status, p.severity, s.name AS sys_name, s.acronym", order: "p.status IN ('Completed','Closed'), p.id DESC",
    hit: (r, t) => ({ title: `#${r.id} ${str(r.weakness)}`, text: snippet(str(r.description), t), href: `/systems/${r.system_id}/poam/${r.id}`, system: sysName(r), meta: `${str(r.status)} · ${str(r.severity)}` }) },
  { key: "risks", label: "Risks", from: "risk_assessments x JOIN systems s ON s.id = x.system_id", columns: ["x.title", "x.threat", "x.vulnerability", "x.notes", "x.response_plan"],
    select: "x.id, x.system_id, x.title, x.threat, x.vulnerability, x.risk, s.name AS sys_name, s.acronym", order: "x.id DESC",
    hit: (r, t) => ({ title: str(r.title), text: snippet(`${str(r.threat)} ${str(r.vulnerability)}`, t), href: `/systems/${r.system_id}/risks#risk-${r.id}`, system: sysName(r), meta: `Risk ${str(r.risk)}` }) },
  { key: "artifacts", label: "Artifacts", from: "artifacts a JOIN systems s ON s.id = a.system_id", columns: ["a.title", "a.filename", "a.category", "a.sha256"],
    select: "a.id, a.system_id, a.title, a.filename, a.category, a.uploaded_at, s.name AS sys_name, s.acronym", order: "a.id DESC",
    hit: (r) => ({ title: str(r.title), text: `${str(r.filename)} · ${str(r.category)}`, href: `/api/artifacts/${r.id}`, system: sysName(r), meta: str(r.uploaded_at).slice(0, 10) }) },
  { key: "evidence", label: "Evidence requests", from: "evidence_requests e JOIN systems s ON s.id = e.system_id", columns: ["e.title", "e.detail", "e.response"],
    select: "e.id, e.system_id, e.title, e.detail, e.status, s.name AS sys_name, s.acronym", order: "e.id DESC",
    hit: (r, t) => ({ title: `#${r.id} ${str(r.title)}`, text: snippet(str(r.detail), t), href: `/systems/${r.system_id}/evidence?r=${r.id}#request`, system: sysName(r), meta: str(r.status) }) },
  { key: "incidents", label: "Incidents", from: "incidents i JOIN systems s ON s.id = i.system_id", columns: ["i.title", "i.description", "i.affected", "i.root_cause", "i.category"],
    select: "i.id, i.system_id, i.title, i.description, i.stage, i.category, s.name AS sys_name, s.acronym", order: "i.id DESC",
    hit: (r, t) => ({ title: str(r.title), text: snippet(str(r.description), t), href: `/systems/${r.system_id}/incidents/${r.id}`, system: sysName(r), meta: `${str(r.category)} · ${str(r.stage)}` }) },
  { key: "changes", label: "Change requests", from: "change_requests x JOIN systems s ON s.id = x.system_id", columns: ["x.title", "x.description", "x.analysis"],
    select: "x.id, x.system_id, x.title, x.description, x.status, s.name AS sys_name, s.acronym", order: "x.id DESC",
    hit: (r, t) => ({ title: str(r.title), text: snippet(str(r.description), t), href: `/systems/${r.system_id}/monitor?change=${r.id}`, system: sysName(r), meta: str(r.status) }) },
  { key: "interconnections", label: "Interconnections", from: "interconnections x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.partner_system", "x.partner_poc", "x.ports", "x.notes"],
    select: "x.id, x.system_id, x.name, x.partner_system, x.agreement_type, x.status, s.name AS sys_name, s.acronym", order: "x.name",
    hit: (r) => ({ title: str(r.name), text: `${str(r.partner_system)} · ${str(r.agreement_type)}`, href: `/systems/${r.system_id}/interconnections`, system: sysName(r), meta: str(r.status) }) },
  { key: "components", label: "Inventory", from: "components x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.ip_or_fqdn", "x.vendor", "x.version", "x.location", "x.notes"],
    select: "x.id, x.system_id, x.name, x.kind, x.vendor, x.version, x.ip_or_fqdn, s.name AS sys_name, s.acronym", order: "x.name",
    hit: (r) => ({ title: str(r.name), text: [r.vendor, r.version, r.ip_or_fqdn].map(str).filter(Boolean).join(" · "), href: `/systems/${r.system_id}/inventory`, system: sysName(r), meta: str(r.kind) }) },
  { key: "vulns", label: "Vulnerabilities (current scans)", from: "scan_findings f JOIN scan_hosts h ON h.id = f.host_id JOIN systems s ON s.id = h.system_id", where: "h.superseded = 0",
    columns: ["f.plugin_name", "CAST(f.plugin_id AS TEXT)", "f.cves", "f.iavm", "h.host_key", "h.ip"], select: "h.system_id, f.plugin_id, f.plugin_name, f.cves, h.host_key, f.cat, s.name AS sys_name, s.acronym", order: "f.cat = 'low', f.cat = 'medium', f.plugin_id",
    hit: (r) => ({ title: `${str(r.plugin_id)} ${str(r.plugin_name)}`, text: `${str(r.host_key)}${str(r.cves) !== "[]" ? ` · ${(JSON.parse(str(r.cves)) as string[]).slice(0, 6).join(", ")}` : ""}`, href: `/systems/${r.system_id}/scans?host=${encodeURIComponent(str(r.host_key))}`, system: sysName(r), meta: r.cat === "high" ? "CAT I" : r.cat === "medium" ? "CAT II" : "CAT III" }) },
  { key: "stigs", label: "STIG findings (current checklists)", from: "stig_findings f JOIN stig_checklists k ON k.id = f.checklist_id JOIN systems s ON s.id = k.system_id", where: "k.superseded = 0",
    columns: ["f.vuln_id", "f.rule_id", "f.rule_ver", "f.rule_title", "k.host_name", "k.stig_title"], select: "k.system_id, f.vuln_id, f.rule_title, f.status, k.host_name, k.stig_title, s.name AS sys_name, s.acronym", order: "f.status <> 'Open', f.vuln_id",
    hit: (r) => ({ title: `${str(r.vuln_id)} ${str(r.rule_title)}`, text: `${str(r.host_name)} · ${str(r.stig_title)}`, href: `/systems/${r.system_id}/stigs`, system: sysName(r), meta: str(r.status).replace(/_/g, " ") }) },
  { key: "comments", label: "Comments", from: "comments m JOIN systems s ON s.id = m.system_id LEFT JOIN users au ON au.id = m.author_id", where: "m.deleted_at IS NULL", columns: ["m.body"],
    select: "m.id, m.system_id, m.entity, m.ref, m.body, au.display_name AS author, m.created_at, s.name AS sys_name, s.acronym", order: "m.id DESC",
    hit: (r, t) => ({ title: `${str(r.author) || "Former user"} on ${commentLabel(r.entity as Entity, str(r.ref))}`, text: snippet(str(r.body), t), href: commentLink(Number(r.system_id), r.entity as Entity, str(r.ref)), system: sysName(r), meta: str(r.created_at).slice(0, 10) }) },
  { key: "fw_assessments", label: "800-171 and CMMC assessments", from: "fw_assessments x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.scope", "x.assessor", "x.assessment_uid", "x.ssp_ref", "x.cage_codes"],
    select: "x.id, x.system_id, x.name, x.target, x.status, x.scope, x.assessed_on, s.name AS sys_name, s.acronym", order: "x.id DESC",
    hit: (r, t) => ({ title: str(r.name), text: snippet(str(r.scope), t) || (fwTarget(str(r.target))?.label ?? ""), href: `/systems/${r.system_id}/frameworks/${r.id}`, system: sysName(r), meta: `${fwTarget(str(r.target))?.label ?? ""} · ${str(r.status)}` }) },
  { key: "fw_results", label: "800-171 and CMMC result notes", from: "fw_results x JOIN fw_assessments a ON a.id = x.assessment_id JOIN systems s ON s.id = a.system_id", where: "x.note <> ''", columns: ["x.note", "x.req_id"],
    select: "x.assessment_id, x.req_id, x.result, x.note, a.name AS aname, a.system_id, s.name AS sys_name, s.acronym", order: "x.assessment_id DESC, x.req_id",
    hit: (r, t) => ({ title: `${str(r.req_id)} in ${str(r.aname)}`, text: snippet(str(r.note), t), href: `/systems/${r.system_id}/frameworks/${r.assessment_id}/${encodeURIComponent(str(r.req_id))}`, system: sysName(r), meta: str(r.result) || "Not assessed" }) },
  { key: "fw_ssp", label: "SP 800-171 system security plans", from: "fw_ssp x JOIN systems s ON s.id = x.system_id", where: "(x.statement <> '' OR x.responsible <> '')", columns: ["x.statement", "x.responsible", "x.req_id"],
    select: "x.system_id, x.rev, x.req_id, x.status, x.statement, s.name AS sys_name, s.acronym", order: "s.name, x.rev, x.req_id",
    hit: (r, t) => ({ title: `${str(r.req_id)} (${r.rev === "r3" ? "Rev 3" : "Rev 2"} plan)`, text: snippet(str(r.statement), t), href: `/systems/${r.system_id}/frameworks/ssp?rev=${str(r.rev)}&family=${encodeURIComponent(str(r.req_id).split(".").slice(0, 2).join("."))}`, system: sysName(r), meta: str(r.status) || "Status not set" }) },
  { key: "fw_ssp_odp", label: "SP 800-171 Rev 3 parameter values", from: "fw_ssp_odp x JOIN systems s ON s.id = x.system_id", columns: ["x.value", "x.odp_id"],
    select: "x.system_id, x.odp_id, x.value, s.name AS sys_name, s.acronym", order: "s.name, x.odp_id",
    hit: (r, t) => ({ title: `${str(r.odp_id).replace(/^A\./, "")} (Rev 3 plan)`, text: snippet(str(r.value), t), href: `/systems/${r.system_id}/frameworks/ssp?rev=r3&family=${str(r.odp_id).slice(2, 7)}`, system: sysName(r), meta: "Parameter value" }) },
  { key: "crypto", label: "Cryptographic inventory", from: "crypto_items x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.algorithms", "x.module", "x.vendor", "x.cmvp_cert", "x.notes"],
    select: "x.id, x.system_id, x.name, x.algorithms, x.module, x.validation, x.cmvp_cert, x.status, s.name AS sys_name, s.acronym", order: "s.name, x.name",
    hit: (r, t) => ({ title: str(r.name), text: snippet([str(r.algorithms), str(r.module), r.cmvp_cert ? `CMVP ${str(r.cmvp_cert)}` : ""].filter(Boolean).join(" · "), t), href: `/systems/${r.system_id}/crypto?edit=${r.id}`, system: sysName(r), meta: `${str(r.validation) || "Validation unknown"} · ${str(r.status)}` }) },
  { key: "sanitization", label: "Media sanitization records", from: "media_sanitization x JOIN systems s ON s.id = x.system_id", columns: ["x.serial", "x.description", "x.tool", "x.performed_by", "x.verified_by", "x.notes"],
    select: "x.id, x.system_id, x.serial, x.description, x.media_type, x.method, x.performed_on, s.name AS sys_name, s.acronym", order: "x.performed_on DESC, x.id DESC",
    hit: (r, t) => ({ title: `${str(r.media_type)}${r.serial ? ` ${str(r.serial)}` : ""}`, text: snippet([str(r.description), str(r.method)].filter(Boolean).join(" · "), t), href: `/systems/${r.system_id}/inventory/sanitization?edit=${r.id}`, system: sysName(r), meta: str(r.performed_on) }) },
  { key: "maintenance", label: "Maintenance records", from: "maintenance_records x JOIN systems s ON s.id = x.system_id", columns: ["x.description", "x.performed_by", "x.organization", "x.removed", "x.tools", "x.notes"],
    select: "x.id, x.system_id, x.description, x.kind, x.mode, x.performed_by, x.performed_on, s.name AS sys_name, s.acronym", order: "x.performed_on DESC, x.id DESC",
    hit: (r, t) => ({ title: `${str(r.kind)} maintenance, ${str(r.mode).toLowerCase()}`, text: snippet([str(r.description), str(r.performed_by)].filter(Boolean).join(" · "), t), href: `/systems/${r.system_id}/inventory/maintenance?edit=${r.id}#maint-form`, system: sysName(r), meta: str(r.performed_on) }) },
  { key: "maint_people", label: "Authorized maintenance personnel", from: "maintenance_personnel x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.organization", "x.access", "x.notes"],
    select: "x.id, x.system_id, x.name, x.organization, x.authorized_until, s.name AS sys_name, s.acronym", order: "s.name, x.name",
    hit: (r) => ({ title: str(r.name) || str(r.organization), text: [str(r.name) && str(r.organization), r.authorized_until && `until ${str(r.authorized_until)}`].filter(Boolean).join(" · "), href: `/systems/${r.system_id}/inventory/maintenance?person=${r.id}#personnel`, system: sysName(r), meta: "Authorized maintenance personnel" }) },
  { key: "certificates", label: "PKI certificates", from: "certificates x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.subject", "x.issuer", "x.sans", "x.serial", "x.sha256", "REPLACE(x.sha256, ':', '')", "x.notes"],
    select: "x.id, x.system_id, x.name, x.subject, x.issuer_type, x.not_after, x.status, s.name AS sys_name, s.acronym, (SELECT display_name FROM users WHERE id = x.owner_id) AS owner", order: "s.name, x.name",
    hit: (r, t) => ({ title: str(r.name), text: snippet(str(r.subject), t), href: `/systems/${r.system_id}/crypto/certificates?edit=${r.id}#cert-form`, system: sysName(r), meta: [str(r.status), r.not_after ? `expires ${str(r.not_after)}` : "", str(r.issuer_type), r.owner ? `owner ${str(r.owner)}` : ""].filter(Boolean).join(" · ") }) },
  { key: "facilities", label: "Facilities", from: "facilities x JOIN systems s ON s.id = x.system_id", columns: ["x.name", "x.location", "x.approval_ref", "x.approved_by", "x.notes"],
    select: "x.id, x.system_id, x.name, x.location, x.kind, x.approved_level, x.status, s.name AS sys_name, s.acronym, (SELECT display_name FROM users WHERE id = x.owner_id) AS owner", order: "s.name, x.name",
    hit: (r, t) => ({ title: str(r.name), text: snippet([str(r.location), str(r.kind)].filter(Boolean).join(" · "), t), href: `/systems/${r.system_id}/inventory/facilities?edit=${r.id}#facility-form`, system: sysName(r), meta: [str(r.status), r.approved_level ? `approved for ${str(r.approved_level)}` : "", r.owner ? `owner ${str(r.owner)}` : ""].filter(Boolean).join(" · ") }) },
  { key: "packages", label: "Software packages (SBOMs)", from: "sbom_packages p JOIN sbom_documents d ON d.id = p.sbom_id JOIN systems s ON s.id = d.system_id", columns: ["p.name", "p.version", "p.purl", "p.cpe", "p.supplier"],
    select: "p.name, p.version, p.purl, p.supplier, d.id AS sbom_id, d.subject, d.filename, d.system_id, s.name AS sys_name, s.acronym", order: "s.name, p.name",
    hit: (r) => ({ title: `${str(r.name)}${r.version ? ` ${str(r.version)}` : ""}`, text: [str(r.subject) || str(r.filename), str(r.supplier), str(r.purl)].filter(Boolean).join(" · "), href: `/systems/${r.system_id}/supply-chain?sbom=${r.sbom_id}#sbom-${r.sbom_id}`, system: sysName(r), meta: "SBOM package" }) },
  { key: "ia_products", label: "IA products (NIAP)", from: "ia_products x JOIN components c ON c.id = x.component_id JOIN systems s ON s.id = x.system_id", columns: ["c.name", "x.technology", "x.pcl_id", "x.pp", "x.waiver", "x.notes"],
    select: "x.component_id, x.system_id, c.name, x.technology, x.niap, x.pcl_id, s.name AS sys_name, s.acronym", order: "s.name, c.name",
    hit: (r, t) => ({ title: str(r.name), text: snippet([str(r.technology), r.pcl_id ? `PCL ${str(r.pcl_id)}` : ""].filter(Boolean).join(" · "), t), href: `/systems/${r.system_id}/inventory/niap?edit=${r.component_id}#ia-form`, system: sysName(r), meta: str(r.niap) || "NIAP status not recorded" }) },
  { key: "directives", label: "Security directives", org: true, from: "directives d", columns: ["d.number", "d.title", "d.issuer", "d.actions", "d.controls"],
    select: "d.id, d.number, d.title, d.kind, d.issuer, d.status, d.comply_due", order: "d.status = 'Closed', d.id DESC",
    hit: (r, t) => ({ title: `${str(r.number)} ${str(r.title)}`, text: snippet([str(r.kind), str(r.issuer), r.comply_due ? `comply by ${str(r.comply_due)}` : ""].filter(Boolean).join(" · "), t), href: `/directives/${r.id}`, system: null, meta: str(r.status) }) },
  { key: "directive_responses", label: "Responses to security directives", from: "directive_systems x JOIN directives d ON d.id = x.directive_id JOIN systems s ON s.id = x.system_id", where: "x.notes <> ''", columns: ["x.notes"],
    select: "x.directive_id, x.system_id, x.status, x.notes, d.number, s.name AS sys_name, s.acronym", order: "x.directive_id DESC",
    hit: (r, t) => ({ title: `${str(r.number)} response`, text: snippet(str(r.notes), t), href: `/directives/${r.directive_id}#s${r.system_id}`, system: sysName(r), meta: str(r.status) }) },
  { key: "policies", label: "Organization policies", org: true, from: "policy_docs d", columns: ["d.title", "d.owner", "d.notes", "d.location", "d.family"],
    select: "d.id, d.title, d.kind, d.family, d.status", order: "d.family, d.title",
    hit: (r) => ({ title: str(r.title), text: `${str(r.family).toUpperCase()}-1 · ${str(r.kind)}`, href: `/organization/policies?d=${r.id}#doc`, system: null, meta: str(r.status) }) },
];

export function search(u: User, terms: string[], only?: string): Group[] {
  const ids = visibleSystemIds(u);
  const out: Group[] = [];
  const mods = enabledModules();
  for (const src of SOURCES) {
    if (only && src.key !== only) continue;
    if (!searchOn(src.key, mods)) continue;
    const m = matchClause(src.columns, terms);
    const where = [m.sql, ...(src.where ? [src.where] : [])];
    const args: (string | number)[] = [...m.args];
    if (!src.org && ids !== "all") {
      if (!ids.length) continue;
      where.push(`s.id IN (${ids.map(() => "?").join(",")})`);
      args.push(...ids);
    }
    const limit = only ? 200 : PER_GROUP;
    const rows = all<Record<string, unknown>>(`SELECT ${src.select} FROM ${src.from} WHERE ${where.join(" AND ")} ORDER BY ${src.order} LIMIT ${limit + 1}`, ...args);
    if (rows.length) out.push({ key: src.key, label: src.label, hits: rows.slice(0, limit).map((r) => src.hit(r, terms)), more: rows.length > limit });
  }
  if ((!only || only === FW_CATALOG.key) && searchOn(FW_CATALOG.key, mods)) {
    const hits = catalogHits(terms);
    const limit = only ? 200 : PER_GROUP;
    if (hits.length) out.push({ ...FW_CATALOG, hits: hits.slice(0, limit), more: hits.length > limit });
  }
  return out;
}

/** The bundled 800-171 and CMMC requirements (reference material, open to everyone): every term must appear. */
const FW_CATALOG = { key: "fw_catalog", label: "800-171 and CMMC requirements" };
function catalogHits(terms: string[]): Hit[] {
  const out: Hit[] = [];
  for (const set of ["l1", "l2", "l3", "r3"] as SetId[]) for (const r of reqs(set)) {
    const hay = `${r.id} ${r.title} ${r.text}`.toLowerCase();
    if (!terms.every((t) => hay.includes(t.toLowerCase()))) continue;
    out.push({ title: `${r.id}${r.title ? ` ${r.title}` : ""}`, text: snippet(r.text, terms), href: `/frameworks?${new URLSearchParams({ set, q: r.id })}`, system: null, meta: SET_NAMES[set] });
  }
  return out;
}

export const GROUPS = [...SOURCES.map((s) => ({ key: s.key, label: s.label })), FW_CATALOG];
/** The groups of modules in use, for choosing where to search. */
export const searchGroups = () => { const mods = enabledModules(); return GROUPS.filter((g) => searchOn(g.key, mods)); };
