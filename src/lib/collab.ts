import "server-only";
import { q, getSetting } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { guardedFetch, request, type Fetcher } from "./integ-connectors";
import { handlingSettings, findIndicatorsInText } from "./handling";
import { reminderSettings } from "./reminder-settings";
import { networkMode } from "./network";
import { GRAPH_CLOUDS } from "./integ-intune-core";
import { errorMessage, isOneOf } from "./guards-core";
import {
  COLLAB_KINDS, KIND_LABEL, cleanConfig, configProblems, teamsEvents, jiraAuth, jiraIssueBody, jiraCreated, jiraStatus, snAuth, snPoamBody,
  snChangeBody, snCreated, snStatus, snPoamTable, teamsMessage, noticeText, driveItems, pickDrive, drivePath, siteParts, spFileName,
  type CollabKind, type CollabConfig, type PoamOut, type ChangeOut, type ExtStatus, type Notice, type SnTable, type DriveItem,
} from "./collab-core";
export * from "./collab-core";

// Outbound collaboration targets (docs/COLLABORATION.md). Each is set up by an administrator, starts turned off, and
// runs only in connected mode to allow-listed hosts. Every push, refresh, notice and file copy is audited. Built from
// the vendors' API documentation (see collab-core.ts); not run against a live product.

export type Target = { id: number; kind: CollabKind; name: string; config: CollabConfig; enabled: boolean; last_test_at: string | null; last_result: string | null; updated_at: string };
export type Link = {
  id: number; target_id: number; target: string; kind: CollabKind; system_id: number; record_type: string; record_id: number; ext_id: string; ext_key: string; ext_url: string | null;
  ext_status: string | null; ext_state: string | null; ext_approval: string | null; synced_at: string | null; created_at: string; created_by_name: string | null;
};
type TargetRow = { id: number; kind: string; name: string; config: string; enabled: number; last_test_at: string | null; last_result: string | null; updated_at: string };

const parse = (s: string): CollabConfig => { try { const x = JSON.parse(s) as unknown; return x && typeof x === "object" ? x as CollabConfig : {}; } catch { return {}; } };
const toTarget = (r: TargetRow): Target => ({ ...r, kind: isOneOf(COLLAB_KINDS, r.kind) ? r.kind : "jira", config: parse(r.config), enabled: !!r.enabled });

export const targets = async () => (await q.all<TargetRow>("SELECT * FROM collab_targets ORDER BY kind, name")).map(toTarget);
export const targetById = async (id: number) => { const r = await q.get<TargetRow>("SELECT * FROM collab_targets WHERE id = ?", id); return r ? toTarget(r) : null; };
export const enabledTargets = async (kind: CollabKind) => (await q.all<TargetRow>("SELECT * FROM collab_targets WHERE kind = ? AND enabled = 1 ORDER BY name", kind)).map(toTarget);

const assertAdmin = (u: User) => { if (!u.is_admin) throw new Error("Only an administrator can set up collaboration tools."); };

export async function saveTarget(u: User, x: { id?: number | null; kind: string; name: string; config: Record<string, unknown>; enabled: boolean }) {
  assertAdmin(u);
  if (!isOneOf(COLLAB_KINDS, x.kind)) throw new Error("Choose Jira, ServiceNow, Teams or SharePoint.");
  const name = x.name.trim().slice(0, 80);
  if (!name) throw new Error("Name the connection, for example \"Jira (SEC project)\".");
  const config = cleanConfig(x.kind, x.config);
  const p = configProblems(x.kind, config);
  if (p.length) throw new Error(p.join(" "));
  if (await q.get("SELECT 1 AS x FROM collab_targets WHERE name = ? AND id <> ?", name, x.id ?? 0)) throw new Error(`Another connection is already named "${name}".`);
  let id = x.id ?? 0;
  if (id) {
    const old = await targetById(id);
    if (!old || old.kind !== x.kind) throw new Error("Connection not found.");
    await q.run("UPDATE collab_targets SET name = ?, config = ?, enabled = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?", name, JSON.stringify(config), x.enabled ? 1 : 0, u.id, id);
  } else id = (await q.get<{ id: number }>("INSERT INTO collab_targets(kind, name, config, enabled, updated_by) VALUES (?,?,?,?,?) RETURNING id", x.kind, name, JSON.stringify(config), x.enabled ? 1 : 0, u.id))!.id;
  // The settings name environment variables, never their values, so they can be logged whole.
  audit(u, x.id ? "Updated collaboration connection" : "Added collaboration connection", { entity: "collab_target", id, details: { kind: x.kind, name, enabled: x.enabled, config } });
  return id;
}

export async function deleteTarget(u: User, id: number) {
  assertAdmin(u);
  const t = await targetById(id);
  if (!t) throw new Error("Connection not found.");
  const links = (await q.get<{ n: number }>("SELECT COUNT(*) AS n FROM collab_links WHERE target_id = ?", id))!.n;
  await q.run("DELETE FROM collab_targets WHERE id = ?", id);
  audit(u, "Removed collaboration connection", { entity: "collab_target", id, details: { kind: t.kind, name: t.name, links_removed: links } });
}

/* ---------- Shared plumbing ---------- */

function secret(c: CollabConfig, key: string) {
  const name = c[key] ?? "";
  const val = process.env[name];
  if (!val) throw new Error(`The environment variable ${name || "(not set)"} is not set on the server.`);
  return val;
}

/** A target that may be used now: turned on, connected mode, settings complete. */
async function usable(id: number, kind?: CollabKind) {
  const t = await targetById(id);
  if (!t || (kind && t.kind !== kind)) throw new Error("Connection not found.");
  if (!t.enabled) throw new Error(`${t.name} is turned off. An administrator turns it on under Collaboration tools.`);
  if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: collaboration tools are off.");
  const p = configProblems(t.kind, t.config);
  if (p.length) throw new Error(`${t.name} isn't set up: ${p.join(" ")}`);
  return t;
}

/** Refuse to send text that matches a spillage indicator. Nothing has left RAMP when this throws. */
function screenOut(text: string, where: string) {
  const words = handlingSettings().indicators;
  if (!words.length) return;
  const hits = findIndicatorsInText(text, words);
  if (hits.length) throw new Error(`Not sent to ${where}: the text matches spillage indicator${hits.length === 1 ? "" : "s"} #${hits.join(", #")} on the administrator's list. Edit the record, or send a summary only.`);
}

const appUrl = (path: string) => { const b = reminderSettings().baseUrl.replace(/\/+$/, ""); return b ? `${b}${path}` : null; };

async function record(t: Target, result: string) {
  await q.run("UPDATE collab_targets SET last_test_at = datetime('now'), last_result = ? WHERE id = ?", result.slice(0, 500), t.id);
}

/** Who may push a system's records out and refresh their status: the system's editors and assessors, or an admin. */
const WORK_ROLES = [...EDITOR_ROLES, "SCA"] as const;
export const canPush = (u: User, systemId: number) => hasRole(u, systemId, [...WORK_ROLES]);
const assertPush = (u: User, systemId: number) => { if (!canPush(u, systemId)) throw new Error(`You need one of these roles on this system to send its records to a collaboration tool: ${WORK_ROLES.join(", ")}.`); };

/* ---------- Links ---------- */

export const linksFor = (recordType: string, recordId: number) => q.all<Link>(
  `SELECT l.*, t.name AS target, t.kind, u.display_name AS created_by_name FROM collab_links l JOIN collab_targets t ON t.id = l.target_id LEFT JOIN users u ON u.id = l.created_by
   WHERE l.record_type = ? AND l.record_id = ? ORDER BY l.id`, recordType, recordId);

/** Links of a system's records of one type, keyed by record, for list pages. */
export async function linksBySystem(systemId: number, recordType: string) {
  const rows = await q.all<Link>(`SELECT l.*, t.name AS target, t.kind, NULL AS created_by_name FROM collab_links l JOIN collab_targets t ON t.id = l.target_id WHERE l.system_id = ? AND l.record_type = ?`, systemId, recordType);
  const out = new Map<number, Link[]>();
  for (const r of rows) out.set(r.record_id, [...(out.get(r.record_id) ?? []), r]);
  return out;
}

async function saveLink(u: User, t: Target, systemId: number, recordType: string, recordId: number, made: { id: string; key: string; url: string }, st: ExtStatus | null) {
  await q.run(`INSERT INTO collab_links(target_id, system_id, record_type, record_id, ext_id, ext_key, ext_url, ext_status, ext_state, ext_approval, synced_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    t.id, systemId, recordType, recordId, made.id, made.key, made.url, st?.status ?? "Created", st?.state ?? "open", st?.approval ?? null, st ? new Date().toISOString().slice(0, 19).replace("T", " ") : null, u.id);
}

/* ---------- Records as they leave ---------- */

async function poamOut(systemId: number, poamId: number): Promise<PoamOut> {
  const p = await q.get<{ id: number; weakness: string; description: string | null; remediation_plan: string | null; control_id: string | null; severity: string | null; status: string; scheduled_completion: string | null; name: string; acronym: string | null }>(
    "SELECT p.id, p.weakness, p.description, p.remediation_plan, p.control_id, p.severity, p.status, p.scheduled_completion, s.name, s.acronym FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE p.id = ? AND p.system_id = ?", poamId, systemId);
  if (!p) throw new Error("POA&M item not found on this system.");
  const label = p.control_id ? (await q.get<{ label: string }>("SELECT label FROM controls WHERE id = ?", p.control_id))?.label ?? p.control_id.replace(/^rev\d:/, "").toUpperCase() : null;
  return { id: p.id, system: p.name, acronym: p.acronym, weakness: p.weakness, description: p.description ?? "", remediation: p.remediation_plan ?? "", control: label, severity: p.severity, status: p.status, due: p.scheduled_completion, url: appUrl(`/systems/${systemId}/poam/${p.id}`) };
}

async function changeOut(systemId: number, changeId: number): Promise<ChangeOut> {
  const c = await q.get<{ id: number; title: string; description: string; emergency: number; security_impact: string | null; name: string; acronym: string | null }>(
    "SELECT c.id, c.title, c.description, c.emergency, c.security_impact, s.name, s.acronym FROM change_requests c JOIN systems s ON s.id = c.system_id WHERE c.id = ? AND c.system_id = ?", changeId, systemId);
  if (!c) throw new Error("Change not found on this system.");
  return { id: c.id, system: c.name, acronym: c.acronym, title: c.title, description: c.description, emergency: !!c.emergency, impact: c.security_impact, url: appUrl(`/systems/${systemId}/monitor?change=${c.id}#change`) };
}

/* ---------- Jira ---------- */

const jiraHeaders = (t: Target) => ({ Authorization: jiraAuth(t.config, secret(t.config, "tokenEnv")), Accept: "application/json", "Content-Type": "application/json" });

async function jiraFetchStatus(f: Fetcher, t: Target, key: string) {
  const r = await request(f, `${t.config.baseUrl}/rest/api/2/issue/${encodeURIComponent(key)}?fields=status,resolution,resolutiondate`, { headers: jiraHeaders(t) }, `Jira issue ${key}`);
  return jiraStatus(await r.json());
}

/* ---------- ServiceNow ---------- */

const snHeaders = (t: Target) => ({ Authorization: snAuth(t.config, secret(t.config, t.config.authMode === "bearer" ? "tokenEnv" : "passwordEnv")), Accept: "application/json", "Content-Type": "application/json" });

async function snFetchStatus(f: Fetcher, t: Target, table: SnTable, sysId: string) {
  const qs = new URLSearchParams({ sysparm_fields: "number,state,approval,closed_at", sysparm_display_value: "all", sysparm_exclude_reference_link: "true" });
  const r = await request(f, `${t.config.instance}/api/now/table/${table}/${sysId}?${qs}`, { headers: snHeaders(t) }, `ServiceNow ${table}`);
  return snStatus(await r.json(), table);
}

/* ---------- Push a record ---------- */

/** Open a Jira issue, or a ServiceNow incident or change request, for a POA&M item. One per item and connection. */
export async function pushPoam(u: User, systemId: number, poamId: number, targetId: number, f: Fetcher = guardedFetch) {
  assertPush(u, systemId);
  const t = await usable(targetId);
  if (t.kind !== "jira" && t.kind !== "servicenow") throw new Error(`${t.name} doesn't take POA&M items.`);
  const dup = await q.get<{ ext_key: string }>("SELECT ext_key FROM collab_links WHERE target_id = ? AND record_type = 'poam' AND record_id = ?", t.id, poamId);
  if (dup) throw new Error(`This item is already ${dup.ext_key} in ${t.name}. Refresh its status instead.`);
  const p = await poamOut(systemId, poamId);
  let made: { id: string; key: string; url: string };
  if (t.kind === "jira") {
    const body = jiraIssueBody(t.config, p);
    screenOut(`${body.fields.summary}\n${body.fields.description}`, t.name);
    // One attempt: a retried create could open the issue twice.
    const r = await request(f, `${t.config.baseUrl}/rest/api/2/issue`, { method: "POST", headers: jiraHeaders(t), body: JSON.stringify(body) }, "Jira create issue", 1);
    made = jiraCreated(await r.json(), t.config.baseUrl ?? "");
  } else {
    const table = snPoamTable(t.config), body = snPoamBody(t.config, p);
    screenOut(`${body.short_description}\n${body.description}`, t.name);
    const r = await request(f, `${t.config.instance}/api/now/table/${table}?sysparm_input_display_value=true&sysparm_fields=sys_id,number`, { method: "POST", headers: snHeaders(t), body: JSON.stringify(body) }, `ServiceNow create ${table}`, 1);
    made = snCreated(await r.json(), t.config.instance ?? "", table);
  }
  await saveLink(u, t, systemId, "poam", poamId, made, null);
  audit(u, "Sent POA&M item to collaboration tool", { system: systemId, entity: "poam", id: poamId, details: { connection: t.name, kind: t.kind, key: made.key, detail: t.config.detail === "full" ? "full" : "summary" } });
  return made;
}

/** Open a ServiceNow change request for a RAMP change request, so its approval there can be checked here. */
export async function pushChange(u: User, systemId: number, changeId: number, targetId: number, f: Fetcher = guardedFetch) {
  assertPush(u, systemId);
  const t = await usable(targetId, "servicenow");
  if (t.config.changes !== "1") throw new Error(`${t.name} isn't set up to take change requests.`);
  const dup = await q.get<{ ext_key: string }>("SELECT ext_key FROM collab_links WHERE target_id = ? AND record_type = 'change' AND record_id = ?", t.id, changeId);
  if (dup) throw new Error(`This change is already ${dup.ext_key} in ${t.name}. Refresh its status instead.`);
  const x = await changeOut(systemId, changeId), body = snChangeBody(t.config, x);
  screenOut(`${body.short_description}\n${body.description}`, t.name);
  const r = await request(f, `${t.config.instance}/api/now/table/change_request?sysparm_input_display_value=true&sysparm_fields=sys_id,number`, { method: "POST", headers: snHeaders(t), body: JSON.stringify(body) }, "ServiceNow create change_request", 1);
  const made = snCreated(await r.json(), t.config.instance ?? "", "change_request");
  await saveLink(u, t, systemId, "change", changeId, made, null);
  audit(u, "Sent change request to ServiceNow", { system: systemId, entity: "change", id: changeId, details: { connection: t.name, key: made.key } });
  return made;
}

/** Read the current status of each linked ticket of a record. Returns what changed, for the message. */
export async function refreshLinks(u: User, systemId: number, recordType: "poam" | "change", recordId: number, f: Fetcher = guardedFetch) {
  if (!canPush(u, systemId)) throw new Error("You need an editor or assessor role on this system to refresh ticket status.");
  const links = (await linksFor(recordType, recordId)).filter((l) => l.system_id === systemId);
  if (!links.length) throw new Error("Nothing linked to refresh.");
  const out: string[] = [], errors: string[] = [];
  for (const l of links) {
    try {
      const t = await usable(l.target_id);
      const st = t.kind === "jira" ? await jiraFetchStatus(f, t, l.ext_key)
        : t.kind === "servicenow" ? await snFetchStatus(f, t, recordType === "change" ? "change_request" : snPoamTable(t.config), l.ext_id) : null;
      if (!st) continue;
      await q.run("UPDATE collab_links SET ext_status = ?, ext_state = ?, ext_approval = ?, synced_at = datetime('now') WHERE id = ?", st.status, st.state, st.approval, l.id);
      if (st.status !== l.ext_status || st.approval !== l.ext_approval) out.push(`${l.ext_key}: ${st.status}${st.approval ? ` (approval: ${st.approval})` : ""}`);
    } catch (e) { errors.push(`${l.ext_key}: ${errorMessage(e)}`); }
  }
  audit(u, "Refreshed collaboration ticket status", { system: systemId, entity: recordType, id: recordId, details: { changed: out, errors: errors.length ? errors : undefined } });
  if (errors.length && !out.length) throw new Error(errors.join(" "));
  return [out.length ? `Updated ${out.join("; ")}.` : "No change since the last refresh.", errors.length ? `Could not refresh ${errors.join("; ")}` : ""].filter(Boolean).join(" ");
}

/** Remove a link without touching the ticket (for example, a ticket deleted on the other side). */
export async function unlink(u: User, systemId: number, linkId: number) {
  const l = await q.get<{ id: number; system_id: number; record_type: string; record_id: number; ext_key: string; target_id: number }>("SELECT * FROM collab_links WHERE id = ? AND system_id = ?", linkId, systemId);
  if (!l) throw new Error("Link not found.");
  assertPush(u, systemId);
  await q.run("DELETE FROM collab_links WHERE id = ?", linkId);
  audit(u, "Removed collaboration link", { system: systemId, entity: l.record_type, id: l.record_id, details: { key: l.ext_key, target: l.target_id } });
}

/* ---------- Teams ---------- */

/**
 * Post a notice to every Teams connection that takes this event. In the background: a failure is recorded on the
 * connection and audited, never thrown, so the action that raised it still succeeds.
 */
export function postNotice(n: Notice, f: Fetcher = guardedFetch): Promise<void> {
  return (async () => {
    if (networkMode() !== "connected") return;
    let list: Target[];
    try { list = (await enabledTargets("teams")).filter((t) => teamsEvents(t.config).includes(n.event)); } catch { return; }
    for (const t of list) {
      try { await sendTeams(t, n, f); await record(t, `Posted: ${n.title}`.slice(0, 200)); }
      catch (e) {
        await record(t, `Failed: ${errorMessage(e)}`).catch(() => undefined);
        try { audit(null, "Teams notice failed", { entity: "collab_target", id: t.id, details: { connection: t.name, event: n.event, error: errorMessage(e).slice(0, 300) } }); } catch { /* logged on the connection */ }
      }
    }
  })();
}

async function sendTeams(t: Target, n: Notice, f: Fetcher) {
  if (configProblems("teams", t.config).length) throw new Error("The connection isn't set up.");
  screenOut(noticeText(n, t.config), t.name);
  const url = secret(t.config, "webhookEnv");
  if (!/^https:\/\//i.test(url)) throw new Error(`${t.config.webhookEnv} must hold an https:// webhook URL.`);
  await request(f, url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(teamsMessage(n, t.config, bannerText())) }, `Teams webhook (${t.name})`, 2);
}

const bannerText = () => (getSetting("classification_banner") ?? "").trim();

/** The URL of a page in RAMP, when the base URL is set (Settings, reminders). */
export const rampUrl = appUrl;

/* ---------- SharePoint / OneDrive ---------- */

type Graph = { token: string; graph: string; driveId: string; site: { host: string; path: string } };

async function graphSession(f: Fetcher, t: Target): Promise<Graph> {
  const c = t.config, cloud = GRAPH_CLOUDS[c.cloud ?? ""];
  if (!cloud) throw new Error("Choose the cloud.");
  const site = siteParts(c.siteUrl ?? "");
  if (!site) throw new Error("Set the site URL.");
  const r = await request(f, `${cloud.login}/${c.tenantId}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId ?? "", client_secret: secret(c, "secretEnv"), scope: c.scope || cloud.scope || "" }) }, "Microsoft sign-in");
  const j = await r.json() as { access_token?: unknown };
  if (typeof j.access_token !== "string") throw new Error("Microsoft sign-in returned no access token.");
  const h = { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" };
  const s = await (await request(f, `${cloud.graph}/v1.0/sites/${site.host}:${site.path}?$select=id`, { headers: h }, "Graph site")).json() as { id?: unknown };
  if (typeof s.id !== "string") throw new Error("Microsoft Graph didn't return the site's ID. Check the site URL and that the app has access to the site (Sites.Selected with a grant on this site).");
  const drives = await (await request(f, `${cloud.graph}/v1.0/sites/${encodeURIComponent(s.id)}/drives?$select=id,name`, { headers: h }, "Graph document libraries")).json();
  return { token: j.access_token, graph: cloud.graph, driveId: pickDrive(drives, c.library ?? "").id, site };
}

const gh = (g: Graph) => ({ Authorization: `Bearer ${g.token}`, Accept: "application/json" });

/** List a folder of the connection's library: its folder, or a sub-folder of it. At most 1,000 entries. */
export async function spList(u: User, systemId: number, targetId: number, sub: string, f: Fetcher = guardedFetch): Promise<{ items: DriveItem[]; path: string; more: boolean }> {
  assertPush(u, systemId);
  const t = await usable(targetId, "sharepoint");
  if (/(^|\/)\.\.(\/|$)/.test(sub)) throw new Error("Choose a folder inside the connection's folder.");
  return listFolder(f, t, sub);
}

async function listFolder(f: Fetcher, t: Target, sub: string): Promise<{ items: DriveItem[]; path: string; more: boolean }> {
  const g = await graphSession(f, t);
  const path = [t.config.folder ?? "", sub].filter(Boolean).join("/");
  const sel = "$select=id,name,size,folder,file,lastModifiedDateTime,lastModifiedBy,webUrl&$top=200";
  let url: string | null = path ? `${g.graph}/v1.0/drives/${g.driveId}/root:/${drivePath(path)}:/children?${sel}` : `${g.graph}/v1.0/drives/${g.driveId}/root/children?${sel}`;
  const items: DriveItem[] = [];
  while (url && items.length < 1000) {
    if (!url.startsWith(`${g.graph}/`)) throw new Error("Microsoft Graph sent a next-page link to another host.");
    const page = driveItems(await (await request(f, url, { headers: gh(g) }, "Graph folder")).json());
    items.push(...page.items); url = page.next;
  }
  items.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
  return { items, path, more: !!url };
}

/** Download one file from the connection's library, for the caller to screen and store as an artifact. */
export async function spDownload(u: User, systemId: number, targetId: number, itemId: string, f: Fetcher = guardedFetch) {
  assertPush(u, systemId);
  if (!/^[\w!.-]{1,200}$/.test(itemId)) throw new Error("Choose a file.");
  const t = await usable(targetId, "sharepoint");
  const g = await graphSession(f, t);
  const meta = await (await request(f, `${g.graph}/v1.0/drives/${g.driveId}/items/${encodeURIComponent(itemId)}?$select=id,name,size,file,folder,webUrl,parentReference,@microsoft.graph.downloadUrl`, { headers: gh(g) }, "Graph file")).json() as Record<string, unknown>;
  const it = driveItems({ value: [meta] }).items[0];
  if (!it || it.folder) throw new Error("That is a folder, not a file.");
  // Only files under the connection's folder: the item's parent path must sit inside it.
  const parent = typeof meta.parentReference === "object" && meta.parentReference && typeof (meta.parentReference as { path?: unknown }).path === "string" ? decodeURIComponent((meta.parentReference as { path: string }).path) : "";
  const base = (t.config.folder ?? "").toLowerCase(), rel = parent.replace(/^\/drive(?:s\/[^/]+)?\/root:?/i, "").replace(/^\//, "").toLowerCase();
  if (base && rel !== base && !rel.startsWith(`${base}/`)) throw new Error("That file is outside the connection's folder.");
  if (it.size > 50 * 1024 * 1024) throw new Error(`${it.name} is larger than 50 MB.`);
  if (!it.downloadUrl) throw new Error("Microsoft Graph gave no download address for that file.");
  const dl = new URL(it.downloadUrl);
  if (dl.hostname.toLowerCase() !== g.site.host) throw new Error(`Microsoft Graph's download address is on ${dl.hostname}, not the site's host.`);
  // The download address is pre-authenticated and short-lived: no Authorization header goes with it.
  const r = await request(f, it.downloadUrl, {}, `Download of ${it.name}`);
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > 50 * 1024 * 1024) throw new Error(`${it.name} is larger than 50 MB.`);
  return { target: t, name: it.name, data, webUrl: it.webUrl, itemId: it.id, modified: it.modified };
}

/** Record that an artifact came from SharePoint (after the caller stored it). */
export async function linkImported(u: User, systemId: number, t: Target, artifactId: number, x: { itemId: string; name: string; webUrl: string | null }) {
  await saveLink(u, t, systemId, "artifact", artifactId, { id: x.itemId, key: x.name, url: x.webUrl ?? "" }, { status: "Imported from SharePoint", state: "done", approval: null, closedAt: null });
  audit(u, "Imported evidence from SharePoint", { system: systemId, entity: "artifact", id: artifactId, details: { connection: t.name, file: x.name, url: x.webUrl } });
}

/** Copy an artifact's file into the connection's folder (a sub-folder per system). Simple upload: at most 50 MB here. */
export async function spUpload(u: User, systemId: number, targetId: number, artifactId: number, read: (stored: string) => Buffer, f: Fetcher = guardedFetch) {
  assertPush(u, systemId);
  const t = await usable(targetId, "sharepoint");
  if (t.config.allowUpload !== "1") throw new Error(`${t.name} isn't set up to store files.`);
  const a = await q.get<{ id: number; filename: string; stored_name: string; mime: string; title: string; sha256: string }>("SELECT id, filename, stored_name, mime, title, sha256 FROM artifacts WHERE id = ? AND system_id = ?", artifactId, systemId);
  if (!a) throw new Error("Artifact not found.");
  const dup = await q.get<{ ext_key: string }>("SELECT ext_key FROM collab_links WHERE target_id = ? AND record_type = 'artifact' AND record_id = ?", t.id, artifactId);
  if (dup) throw new Error(`This artifact is already in ${t.name} as ${dup.ext_key}.`);
  const sys = await q.get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId);
  const data = read(a.stored_name);
  screenOut(`${a.filename}\n${a.title}\n${data.toString("latin1")}`, t.name);
  const g = await graphSession(f, t);
  const name = spFileName(`${a.id}-${a.filename}`), folder = [t.config.folder ?? "", spFileName(sys?.acronym || sys?.name || `system-${systemId}`)].filter(Boolean).join("/");
  // conflictBehavior=fail: never overwrite a file someone else put there.
  const r = await request(f, `${g.graph}/v1.0/drives/${g.driveId}/root:/${drivePath(folder, name)}:/content?@microsoft.graph.conflictBehavior=fail`,
    { method: "PUT", headers: { ...gh(g), "Content-Type": a.mime || "application/octet-stream" }, body: new Uint8Array(data) }, "Graph upload", 1);
  const it = driveItems({ value: [await r.json()] }).items[0];
  if (!it) throw new Error("Microsoft Graph didn't return the stored file.");
  await saveLink(u, t, systemId, "artifact", artifactId, { id: it.id, key: `${folder}/${name}`, url: it.webUrl ?? "" }, { status: "Stored in SharePoint", state: "done", approval: null, closedAt: null });
  audit(u, "Stored artifact in SharePoint", { system: systemId, entity: "artifact", id: artifactId, details: { connection: t.name, path: `${folder}/${name}`, sha256: a.sha256 } });
  return `${folder}/${name}`;
}

/* ---------- Test a connection ---------- */

export async function testTarget(u: User, id: number, f: Fetcher = guardedFetch) {
  assertAdmin(u);
  const t = await targetById(id);
  if (!t) throw new Error("Connection not found.");
  if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: collaboration tools are off.");
  const p = configProblems(t.kind, t.config);
  if (p.length) throw new Error(p.join(" "));
  let msg: string;
  try {
    if (t.kind === "jira") {
      const me = await (await request(f, `${t.config.baseUrl}/rest/api/2/myself`, { headers: jiraHeaders(t) }, "Jira /myself")).json() as { displayName?: unknown };
      await request(f, `${t.config.baseUrl}/rest/api/2/project/${encodeURIComponent(t.config.project ?? "")}`, { headers: jiraHeaders(t) }, `Jira project ${t.config.project}`);
      msg = `Connected as ${typeof me.displayName === "string" ? me.displayName : "the account"}; project ${t.config.project} is visible.`;
    } else if (t.kind === "servicenow") {
      const table = snPoamTable(t.config);
      await request(f, `${t.config.instance}/api/now/table/${table}?sysparm_limit=1&sysparm_fields=sys_id`, { headers: snHeaders(t) }, `ServiceNow ${table}`);
      if (t.config.changes === "1" && table !== "change_request") await request(f, `${t.config.instance}/api/now/table/change_request?sysparm_limit=1&sysparm_fields=sys_id`, { headers: snHeaders(t) }, "ServiceNow change_request");
      msg = `Connected: the account can read ${table}${t.config.changes === "1" && table !== "change_request" ? " and change_request" : ""}. Creating records needs the itil role (or your instance's equivalent).`;
    } else if (t.kind === "teams") {
      await sendTeams(t, { event: teamsEvents(t.config)[0] ?? "review_submitted", title: "RAMP test message: this channel will receive RAMP notices.", facts: [["Connection", t.name]], url: appUrl("/") }, f);
      msg = "Posted a test message. Check that it appeared in the channel.";
    } else {
      const r = await listFolder(f, t, "");
      msg = `Connected: the folder lists ${r.items.length}${r.more ? "+" : ""} item(s).`;
    }
  } catch (e) { await record(t, `Failed: ${errorMessage(e)}`); audit(u, "Tested collaboration connection", { entity: "collab_target", id, details: { name: t.name, ok: false, error: errorMessage(e).slice(0, 300) } }); throw e; }
  await record(t, msg);
  audit(u, "Tested collaboration connection", { entity: "collab_target", id, details: { name: t.name, ok: true } });
  return msg;
}

export const kindLabel = (k: CollabKind) => KIND_LABEL[k];

/** Post a system's event to the Teams connections that take it, in the background. Never throws. */
export function teamsNotice(event: Notice["event"], systemId: number, title: string, facts: [string, string][], path: string, detail?: string) {
  void (async () => {
    if (networkMode() !== "connected") return;
    const s = await q.get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId);
    await postNotice({ event, title, facts: [["System", s ? (s.acronym ? `${s.name} (${s.acronym})` : s.name) : `#${systemId}`], ...facts], ...(detail ? { detail } : {}), url: appUrl(path) });
  })().catch(() => undefined);
}
