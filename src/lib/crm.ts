import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getSystem } from "./systems";
import { bareId, withRev } from "./rev";
import { readTable } from "./table-core";
import { parseCrm, isCrmHeader, crmPlan, type ParsedCrm, type LocalCtl, providerProblems, type InheritedProvider } from "./crm-core";
export * from "./crm-core";

export type Provider = { id: number; name: string; authorization: string; fedramp_id: string; crm_filename: string; crm_sha256: string; imported_at: string | null; controls: number };
export const providersFor = (systemId: number) => all<Provider>(
  "SELECT p.*, (SELECT COUNT(*) FROM system_controls sc WHERE sc.system_id = p.system_id AND sc.provider_id = p.id) AS controls FROM external_providers p WHERE p.system_id = ? ORDER BY p.name", systemId);
export const providerById = (systemId: number, id: number) => get<Provider>("SELECT p.*, 0 AS controls FROM external_providers p WHERE p.system_id = ? AND p.id = ?", systemId, id) ?? null;

const assertEdit = (u: User, systemId: number) => { if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to import a responsibility matrix."); };

export type StoredCrm = { id: number; filename: string; sha256: string; data: ParsedCrm & { sheet?: string } };

export function readCrmUpload(u: User, systemId: number, name: string, data: Buffer) {
  assertEdit(u, systemId);
  const t = readTable(name, data, isCrmHeader);
  const parsed = { ...parseCrm(t.rows), sheet: t.sheet };
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, "crm", name.slice(0, 200), sha, JSON.stringify(parsed)).lastInsertRowid);
  audit(u, "Uploaded customer responsibility matrix", { system: systemId, details: { file: name, sha256: sha, controls: parsed.controls.length } });
  return id;
}

export function storedCrm(systemId: number, id: number, userId: number): StoredCrm | null {
  const r = get<{ id: number; filename: string; sha256: string; data: string }>("SELECT id, filename, sha256, data FROM emass_file_imports WHERE id = ? AND system_id = ? AND user_id = ? AND kind = 'crm' AND created_at >= datetime('now', '-1 day')", id, systemId, userId);
  return r ? { ...r, data: JSON.parse(r.data) } : null;
}

const local = (systemId: number) => all<LocalCtl>("SELECT control_id, included, control_type, inherited_from, provider_id, impl_status FROM system_controls WHERE system_id = ?", systemId).map((r) => ({ ...r, control_id: bareId(r.control_id) }));

export function crmPreview(systemId: number, imp: StoredCrm, providerId: number | null) {
  return crmPlan(imp.data.controls, local(systemId), providerId);
}

/** Apply the matrix: create or update the provider, then set each selected control's type, provider link and responsibilities. */
export function applyCrm(u: User, systemId: number, imp: StoredCrm, provider: { id: number | null; name: string; authorization: string }) {
  assertEdit(u, systemId);
  const s = getSystem(systemId)!;
  if (!provider.id && !provider.name.trim()) throw new Error("Name the cloud service provider (for example: AWS GovCloud (US)).");
  if (provider.id && !providerById(systemId, provider.id)) throw new Error("Provider not found.");
  const res = tx(() => {
    const pid = provider.id ?? Number(run("INSERT INTO external_providers(system_id, name, authorization) VALUES (?,?,?)", systemId, provider.name.trim().slice(0, 200), provider.authorization.trim().slice(0, 300)).lastInsertRowid);
    if (provider.id && provider.authorization.trim()) run("UPDATE external_providers SET authorization = ? WHERE id = ?", provider.authorization.trim().slice(0, 300), pid);
    run("UPDATE external_providers SET crm_filename = ?, crm_sha256 = ?, imported_at = datetime('now'), imported_by = ? WHERE id = ?", imp.filename, imp.sha256, u.id, pid);
    const plan = crmPlan(imp.data.controls, local(systemId), pid);
    let changed = 0, texts = 0;
    for (const c of plan) {
      if (c.action !== "Update" && c.action !== "Unchanged") continue;
      const cid = withRev(s.control_rev, c.id);
      if (c.action === "Update") {
        run(`UPDATE system_controls SET control_type = ?, provider_id = ?, inherited_from = NULL${c.setImplemented ? ", impl_status = 'Implemented'" : ""}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`,
          c.type, c.resp === "customer" ? null : pid, systemId, cid);
        changed++;
      }
      run("UPDATE system_controls SET customer_responsibility = ?, provider_statement = ? WHERE system_id = ? AND control_id = ?", c.customer.slice(0, 8000), c.provider.slice(0, 8000), systemId, cid);
      texts++;
    }
    return { pid, changed, texts, plan };
  });
  const by = (a: string) => res.plan.filter((c) => c.action === a).length;
  audit(u, "Applied customer responsibility matrix", { system: systemId, entity: "provider", id: res.pid, details: { file: imp.filename, sha256: imp.sha256, changed: res.changed, unchanged: by("Unchanged"), not_selected: by("Not selected"), internal: by("Internal provider") } });
  run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
  return res;
}

export function saveProvider(u: User, systemId: number, id: number, name: string, authorization: string, fedrampId = "") {
  assertEdit(u, systemId);
  if (!providerById(systemId, id)) throw new Error("Provider not found.");
  if (!name.trim()) throw new Error("Name the provider.");
  const fr = fedrampId.trim();
  if (fr && !/^[A-Za-z0-9_-]{1,40}$/.test(fr)) throw new Error("A FedRAMP package ID is letters and digits, such as FR1234567890 (from marketplace.fedramp.gov).");
  run("UPDATE external_providers SET name = ?, authorization = ?, fedramp_id = ? WHERE id = ?", name.trim().slice(0, 200), authorization.trim().slice(0, 300), fr, id);
  audit(u, "Updated external provider", { system: systemId, entity: "provider", id, details: { name, authorization, fedramp_id: fr || undefined } });
}

export const PROVIDER_PREFIX = "ext:";
export const providerOptionsFor = (systemId: number) => providersFor(systemId).map((p) => ({ v: `${PROVIDER_PREFIX}${p.id}`, l: `${p.name}${p.authorization ? ` (${p.authorization})` : ""} — external` }));

export const TABLE_EXT_CRM = /\.(csv|tsv|txt|xlsx)$/i;

/** The internal common control providers this system inherits from, with their authorization and how many controls come from each. */
export const inheritedProviders = (systemId: number) => systemRows<InheritedProvider>("inheritedProviders", systemId, "sc.system_id", (where, by) =>
  `SELECT ${by ? "sc.system_id, " : ""}p.id, p.name, p.ato_status, p.ato_expiration, p.disposed_at, COUNT(*) AS controls FROM system_controls sc JOIN systems p ON p.id = sc.inherited_from
   WHERE ${where} AND sc.included = 1 GROUP BY ${by}p.id ORDER BY ${by}p.name`, true);

export const inheritanceProblems = (systemId: number) => providerProblems(inheritedProviders(systemId), new Date().toISOString().slice(0, 10));
