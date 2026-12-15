import { isOneOf } from "./guards-core";
import "server-only";
import { isDate } from "./accred-core";
import crypto from "node:crypto";
import { all, get, run, tx, getSetting } from "./db";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { roleName, type RoleId } from "./rmf";
import { reqs, sourceControls, systemStandings } from "./frameworks";
import { scopePicture } from "./cmmc-scope";
import { summaryLine, rule, type Category } from "./cmmc-scope-core";
import { interconnectPicture } from "./interconnect";
import { SSP_STATUSES, PROVIDED_BY, SSP_REVS, completeness, canonical, draftFromControls, rev2Sources, draftFromRev2, r2Number, odpsOf, odpGaps, odpFill, type SspEntry, type SspRev } from "./ssp171-core";

import { cryptoItems } from "./crypto";
export const isSspRev = (v: unknown): v is SspRev => v === "r2" || v === "r3";

export function sspEntries(systemId: number, rev: SspRev): Map<string, SspEntry & { updated_by: string | null }> {
  const rows = all<SspEntry & { updated_by: string | null }>(`SELECT f.req_id, f.status, f.statement, f.responsible, f.provided_by, f.provider_id, f.planned_date, f.updated_at, u.display_name AS updated_by
    FROM fw_ssp f LEFT JOIN users u ON u.id = f.updated_by WHERE f.system_id = ? AND f.rev = ?`, systemId, rev);
  return new Map(rows.map((r) => [r.req_id, r]));
}

export type OdpValue = { odp_id: string; value: string; updated_by: string | null; updated_at: string | null };

/** The system's values for the Rev 3 organization-defined parameters. */
export function sspOdps(systemId: number): Map<string, OdpValue> {
  const rows = all<OdpValue>("SELECT o.odp_id, o.value, u.display_name AS updated_by, o.updated_at FROM fw_ssp_odp o LEFT JOIN users u ON u.id = o.updated_by WHERE o.system_id = ?", systemId);
  return new Map(rows.map((r) => [r.odp_id, r]));
}

export function sspPicture(systemId: number, rev: SspRev) {
  const list = reqs(rev);
  const entries = sspEntries(systemId, rev);
  const odps = rev === "r3" ? sspOdps(systemId) : new Map<string, OdpValue>();
  const gaps = odpGaps(list, odps);
  return { list, entries, odps, gaps, c: completeness(list.map((r) => r.id), entries, gaps) };
}

const lf = (s: string) => s.replace(/\r\n?/g, "\n");
const pick = <T extends readonly string[]>(l: T, v: string) => (isOneOf(l, v) ? v : "");

/**
 * Save some requirements' entries and, for Rev 3, parameter values. Unknown requirements, parameters, statuses and providers
 * are ignored; clearing a parameter's value removes it.
 */
export function saveSsp(u: User, systemId: number, rev: SspRev, rows: { req: string; status: string; statement: string; responsible: string; provided_by: string; provider_id: number | null; planned_date: string }[], odps: { id: string; value: string }[] = []) {
  const known = new Set(reqs(rev).map((r) => r.id));
  const knownOdp = new Set(rev === "r3" ? reqs("r3").flatMap((r) => odpsOf(r.objectives).map((o) => o.id)) : []);
  const priorOdp = rev === "r3" ? sspOdps(systemId) : new Map<string, OdpValue>();
  let params = 0;
  const services = new Set(all<{ id: number }>("SELECT id FROM components WHERE system_id = ? AND kind = 'Service'", systemId).map((r) => r.id));
  const prior = sspEntries(systemId, rev);
  let changed = 0;
  tx(() => {
    for (const r of rows) {
      if (!known.has(r.req)) continue;
      const e = {
        // Browsers send textarea line breaks as CRLF; store LF so an untouched entry compares equal.
        status: pick(SSP_STATUSES, r.status), statement: lf(r.statement).trim().slice(0, 8000), responsible: r.responsible.trim().slice(0, 300), provided_by: pick(PROVIDED_BY, r.provided_by),
        provider_id: r.provider_id && services.has(r.provider_id) ? r.provider_id : null, planned_date: isDate(r.planned_date) ? r.planned_date : null,
      };
      const p = prior.get(r.req);
      if (p ? p.status === e.status && lf(p.statement) === e.statement && p.responsible === e.responsible && p.provided_by === e.provided_by && p.provider_id === e.provider_id && p.planned_date === e.planned_date
        : !e.status && !e.statement && !e.responsible && !e.provided_by && !e.planned_date) continue;
      run(`INSERT INTO fw_ssp(system_id, rev, req_id, status, statement, responsible, provided_by, provider_id, planned_date, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'))
           ON CONFLICT(system_id, rev, req_id) DO UPDATE SET status = excluded.status, statement = excluded.statement, responsible = excluded.responsible, provided_by = excluded.provided_by,
           provider_id = excluded.provider_id, planned_date = excluded.planned_date, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        systemId, rev, r.req, e.status, e.statement, e.responsible, e.provided_by, e.provider_id, e.planned_date, u.id);
      changed++;
    }
    for (const o of odps) {
      if (!knownOdp.has(o.id)) continue;
      const value = o.value.trim().slice(0, 1000);
      if ((priorOdp.get(o.id)?.value ?? "") === value) continue;
      if (value) run(`INSERT INTO fw_ssp_odp(system_id, odp_id, value, updated_by, updated_at) VALUES (?,?,?,?,datetime('now'))
        ON CONFLICT(system_id, odp_id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, systemId, o.id, value, u.id);
      else run("DELETE FROM fw_ssp_odp WHERE system_id = ? AND odp_id = ?", systemId, o.id);
      params++;
    }
  });
  if (changed || params) audit(u, "Updated the SP 800-171 system security plan", { system: systemId, details: { rev, changed, ...(params ? { parameters: params } : {}) } });
  return { changed, params };
}

/** Fill empty Rev 3 descriptions from the implementation statements of each requirement's SP 800-53 source controls. */
export function draftRev3(u: User, systemId: number) {
  const prior = sspEntries(systemId, "r3");
  let drafted = 0;
  tx(() => {
    for (const r of reqs("r3")) {
      if (prior.get(r.id)?.statement.trim()) continue;
      const src = sourceControls(systemId, r.controls);
      const text = draftFromControls(src);
      if (!text) continue;
      const roles = [...new Set(src.filter((c) => c.included && c.responsible_role).map((c) => c.responsible_role))].join("; ");
      run(`INSERT INTO fw_ssp(system_id, rev, req_id, statement, responsible, updated_by, updated_at) VALUES (?,?,?,?,?,?,datetime('now'))
           ON CONFLICT(system_id, rev, req_id) DO UPDATE SET statement = excluded.statement, responsible = CASE WHEN responsible = '' THEN excluded.responsible ELSE responsible END,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`, systemId, "r3", r.id, text.slice(0, 8000), roles.slice(0, 300), u.id);
      drafted++;
    }
  });
  if (drafted) audit(u, "Drafted SP 800-171 Rev 3 plan text from SP 800-53 statements", { system: systemId, details: { drafted } });
  return drafted;
}

/**
 * Fill empty Rev 3 entries from the Rev 2 plan: the entry with the same number, plus those Rev 3 withdrew into it. The
 * responsible party and provider carry over from the same-number entry; statuses are left for a person to set.
 */
export function draftRev3FromRev2(u: User, systemId: number) {
  const r2 = sspEntries(systemId, "r2"), r3 = sspEntries(systemId, "r3");
  const map = rev2Sources(reqs("r3", true), new Set(reqs("r2").map((r) => r.id)));
  let drafted = 0;
  tx(() => {
    for (const r of reqs("r3")) {
      if (r3.get(r.id)?.statement.trim()) continue;
      const src = (map.get(r.id) ?? []).map((n) => ({ r2: n, statement: r2.get(n)?.statement ?? "", same: n === r2Number(r.id) }));
      const text = draftFromRev2(src);
      if (!text) continue;
      const same = r2.get(r2Number(r.id));
      run(`INSERT INTO fw_ssp(system_id, rev, req_id, statement, responsible, provided_by, provider_id, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'))
           ON CONFLICT(system_id, rev, req_id) DO UPDATE SET statement = excluded.statement,
           responsible = CASE WHEN responsible = '' THEN excluded.responsible ELSE responsible END,
           provided_by = CASE WHEN provided_by = '' THEN excluded.provided_by ELSE provided_by END,
           provider_id = COALESCE(provider_id, excluded.provider_id), updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        systemId, "r3", r.id, text.slice(0, 8000), same?.responsible ?? "", same?.provided_by ?? "", same?.provider_id ?? null, u.id);
      drafted++;
    }
  });
  if (drafted) audit(u, "Drafted SP 800-171 Rev 3 plan text from the Rev 2 plan", { system: systemId, details: { drafted } });
  return drafted;
}

/* ---------------- organization values for the Rev 3 parameters ---------------- */

export type OrgOdp = { odp_id: string; value: string; source: string; updated_by: string | null; updated_at: string | null };

/** Every Rev 3 parameter with its requirement. */
export const allOdps = () => reqs("r3").flatMap((r) => odpsOf(r.objectives).map((o) => ({ ...o, req: r.id, family: r.family, familyTitle: r.familyTitle, title: r.title })));

export function orgOdps(): Map<string, OrgOdp> {
  const rows = all<OrgOdp>("SELECT o.odp_id, o.value, o.source, u.display_name AS updated_by, o.updated_at FROM org_odp o LEFT JOIN users u ON u.id = o.updated_by");
  return new Map(rows.map((r) => [r.odp_id, r]));
}

/**
 * Set organization values (administrators). A row without a source keeps the one already recorded; a blank value removes
 * the organization value when `clearBlank` (the form) and is skipped otherwise (an import).
 */
export function saveOrgOdps(u: User, rows: { id: string; value: string; source: string }[], opts: { clearBlank: boolean }) {
  const known = new Set(allOdps().map((o) => o.id));
  const prior = orgOdps();
  let changed = 0;
  tx(() => {
    for (const r of rows) {
      if (!known.has(r.id)) continue;
      const p = prior.get(r.id);
      const value = r.value.trim().slice(0, 1000), source = (r.source.trim() || p?.source || "").slice(0, 300);
      if (!value) { if (opts.clearBlank && p) { run("DELETE FROM org_odp WHERE odp_id = ?", r.id); changed++; } continue; }
      if (p && p.value === value && p.source === source) continue;
      run(`INSERT INTO org_odp(odp_id, value, source, updated_by, updated_at) VALUES (?,?,?,?,datetime('now'))
        ON CONFLICT(odp_id) DO UPDATE SET value = excluded.value, source = excluded.source, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, r.id, value, source, u.id);
      changed++;
    }
  });
  if (changed) audit(u, "Set organization values for SP 800-171 Rev 3 parameters", { details: { changed } });
  return changed;
}

/** Fill the parameters a system's Rev 3 plan leaves blank with the organization's values; the plan's own values stay. */
export function fillOdpsFromOrg(u: User, systemId: number) {
  const fill = odpFill(allOdps().map((o) => o.id), sspOdps(systemId), orgOdps());
  tx(() => {
    for (const f of fill) run(`INSERT INTO fw_ssp_odp(system_id, odp_id, value, updated_by, updated_at) VALUES (?,?,?,?,datetime('now'))
      ON CONFLICT(system_id, odp_id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, systemId, f.id, f.value, u.id);
  });
  if (fill.length) audit(u, "Filled SP 800-171 Rev 3 parameters from the organization's values", { system: systemId, details: { filled: fill.length } });
  return fill.length;
}

/* ---------------- published versions ---------------- */

export type SspSnapshot = ReturnType<typeof buildSnapshot>;

/** The plan as it stands: system details, roles, required frameworks, scope, providers, interconnections and every requirement. */
export function buildSnapshot(systemId: number, rev: SspRev, meta: { title: string; version: string; published_on: string; approved_by: string }) {
  const sys = getSystem(systemId)!;
  const { list, entries, odps, c } = sspPicture(systemId, rev);
  const sc = scopePicture(systemId);
  const services = new Map(sc.assets.filter((a) => a.kind === "Service").map((a) => [a.id, a.name]));
  return {
    format: "rmf-tracker/ssp-800-171/1", rev, framework: SSP_REVS[rev], ...meta, organization: getSetting("org_name") ?? "",
    system: { name: sys.name, acronym: sys.acronym ?? "", system_type: sys.system_type, description: sys.description, mission: sys.mission, boundary: sys.boundary, environment: sys.environment,
      interconnections: sys.interconnections, users: sys.users_description },
    roles: all<{ role: string; name: string; email: string | null }>("SELECT r.role, u.display_name AS name, u.email FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 ORDER BY r.role, u.display_name", systemId)
      .map((r) => ({ role: roleName(r.role as RoleId), name: r.name, email: r.email ?? "" })),
    frameworks: systemStandings(systemId).map((r) => ({ framework: r.t.label, basis: r.basis, standing: r.standing.state })),
    scope: { level: sc.level, summary: summaryLine(sc.summary),
      assets: sc.assets.filter((a) => a.category).map((a) => ({ name: a.name, kind: a.kind, category: a.category, specialized: a.specialized, in_scope: rule(sc.level, a.category as Category).inScope, diagram: !!a.diagram, note: a.note })) },
    providers: sc.services.filter((x) => x.t.esp).map((x) => ({ name: x.a.name, vendor: x.a.vendor, csp: !!x.a.esp_csp, handles: x.a.esp_data, fedramp: x.a.esp_fedramp, crm: !!x.a.esp_crm, treatment: x.t.treatment })),
    connections: interconnectPicture(systemId).list.filter((x) => x.status !== "Disconnected").map((x) => ({ name: x.name, partner: [x.partner_system, x.partner_org].filter(Boolean).join(", "), direction: x.direction, agreement: [x.agreement_type, x.agreement_ref].filter(Boolean).join(" "), expires: x.expiration_date ?? "" })),
    crypto: cryptoItems(systemId).filter((c) => c.status === "In use" && c.protects_cui).map((c) => ({ name: c.name, use: c.use, algorithms: c.algorithms, module: c.module, vendor: c.vendor,
      validation: c.validation || "Unknown", cmvp_cert: c.cmvp_cert, cert_status: c.cert_status })),
    summary: { total: c.total, documented: c.documented, ...c.by },
    requirements: list.map((r) => {
      const e = entries.get(r.id);
      return { id: r.id, family: r.familyTitle, title: r.title, text: r.text, status: e?.status ?? "", statement: e?.statement ?? "", responsible: e?.responsible ?? "",
        provided_by: e?.provided_by ?? "", provider: e?.provider_id ? services.get(e.provider_id) ?? "" : "", planned_date: e?.planned_date ?? "",
        ...(rev === "r3" ? { odps: odpsOf(r.objectives).map((o) => ({ id: o.id, text: o.text, value: odps.get(o.id)?.value ?? "" })) } : {}) };
    }),
  };
}

/** Publish a version: every requirement needs a complete entry. The snapshot is kept unchanged with its SHA-256. */
export function publishSsp(u: User, systemId: number, rev: SspRev, meta: { title: string; version: string; published_on: string; approved_by: string }) {
  const title = meta.title.trim().slice(0, 300), version = meta.version.trim().slice(0, 40), approved_by = meta.approved_by.trim().slice(0, 200);
  if (!title || !version) throw new Error("Give the plan a title and a version.");
  if (!isDate(meta.published_on) || meta.published_on > new Date().toISOString().slice(0, 10)) throw new Error("The publication date can't be in the future.");
  if (get("SELECT 1 FROM fw_ssp_versions WHERE system_id = ? AND rev = ? AND version = ?", systemId, rev, version)) throw new Error(`Version ${version} is already published; use a new version number.`);
  const { c } = sspPicture(systemId, rev);
  if (c.problems.length) throw new Error(`${c.problems.length} item(s) are incomplete, for example ${c.problems.slice(0, 3).map((p) => `${p.req}: ${p.problem}`).join("; ")}`);
  const snap = buildSnapshot(systemId, rev, { title, version, published_on: meta.published_on, approved_by });
  const text = canonical(snap);
  const sha256 = crypto.createHash("sha256").update(text).digest("hex");
  const id = Number(run(`INSERT INTO fw_ssp_versions(system_id, rev, version, title, published_on, approved_by, snapshot, sha256, published_by) VALUES (?,?,?,?,?,?,?,?,?)`,
    systemId, rev, version, title, meta.published_on, approved_by, text, sha256, u.id).lastInsertRowid);
  audit(u, "Published the SP 800-171 system security plan", { system: systemId, entity: "ssp", id, details: { rev, version, title, published_on: meta.published_on, sha256 } });
  return { id, sha256 };
}

export type SspVersion = { id: number; system_id: number; rev: SspRev; version: string; title: string; published_on: string; approved_by: string; sha256: string; snapshot: string; published_by: string | null; created_at: string };
export const sspVersions = (systemId: number, rev: SspRev) => all<SspVersion>(
  "SELECT v.*, u.display_name AS published_by FROM fw_ssp_versions v LEFT JOIN users u ON u.id = v.published_by WHERE v.system_id = ? AND v.rev = ? ORDER BY v.published_on DESC, v.id DESC", systemId, rev);
export const latestSsp = (systemId: number, rev: SspRev) => sspVersions(systemId, rev)[0] ?? null;
export const sspVersion = (id: number) => get<SspVersion>("SELECT v.*, u.display_name AS published_by FROM fw_ssp_versions v LEFT JOIN users u ON u.id = v.published_by WHERE v.id = ?", id);

/** The stored snapshot, and whether it still matches its recorded SHA-256. */
export function readSnapshot(v: SspVersion): { snap: SspSnapshot | null; intact: boolean } {
  const intact = crypto.createHash("sha256").update(v.snapshot).digest("hex") === v.sha256;
  try { const snap = JSON.parse(v.snapshot); return { snap: snap?.format ? snap : null, intact }; } catch { return { snap: null, intact }; }
}
