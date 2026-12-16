// Collaboration tools (docs/COLLABORATION.md): Atlassian Jira, ServiceNow ITSM and Change, Microsoft Teams and
// SharePoint or OneDrive. Pure: settings checks, request bodies, and reading the replies. The server module (collab.ts)
// makes the calls through the outbound rules (connected mode, HTTPS, allow-listed hosts, no redirects).
//
// Built from the vendors' public API documentation and not run against a live Jira, ServiceNow, Teams or SharePoint:
// - Jira REST API v2 (Cloud and Data Center): POST /rest/api/2/issue with fields project, summary, description,
//   issuetype, labels and duedate; GET /rest/api/2/issue/{key}?fields=status,resolution,resolutiondate, whose
//   status.statusCategory.key is new, indeterminate or done; GET /rest/api/2/myself. Cloud signs in with an account's
//   email and API token (basic); Data Center 8.14 and later with a personal access token (bearer).
// - ServiceNow Table API: POST /api/now/table/{table} (sysparm_input_display_value lets a reference field such as
//   assignment_group take its display name) and GET /api/now/table/{table}/{sys_id} with sysparm_display_value=all,
//   which gives each field as { value, display_value }. State values are the base system's (incident: 1 New,
//   2 In Progress, 3 On Hold, 6 Resolved, 7 Closed, 8 Canceled; change_request: -5 New to 0 Review, 3 Closed,
//   4 Canceled) and approval is not requested, requested, approved or rejected. Instances can change these.
// - Microsoft Teams: a Workflows webhook (commercial and GCC) or an incoming webhook (GCC High supports only these)
//   accepts { type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content }] }.
//   Microsoft's Teams cloud overview lists neither for DoD, which supports bots only, so DoD is refused here.
// - Microsoft Graph (graph.microsoft.com; graph.microsoft.us for GCC High; dod-graph.microsoft.us for DoD):
//   GET /sites/{host}:/{path}, GET /sites/{id}/drives, GET /drives/{id}/root:/{folder}:/children, the item's
//   @microsoft.graph.downloadUrl (pre-authenticated, on the SharePoint host), and PUT .../{name}:/content.

import { isOneOf, isRecord } from "./guards-core.ts";
import { GRAPH_CLOUDS } from "./integ-intune-core.ts";

export const COLLAB_KINDS = ["jira", "servicenow", "teams", "sharepoint"] as const;
export type CollabKind = (typeof COLLAB_KINDS)[number];
export const KIND_LABEL: Record<CollabKind, string> = { jira: "Atlassian Jira", servicenow: "ServiceNow ITSM and Change", teams: "Microsoft Teams", sharepoint: "SharePoint or OneDrive" };

/** Settings as entered: every value a string, "1" for a ticked box. Secrets are names of RMF_INTEG_ variables. */
export type CollabConfig = Record<string, string>;
export const SECRET_ENV = /^RMF_INTEG_[A-Z0-9_]{1,60}$/;
const HTTPS_BASE = /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.~-]+)*$/i;
const v = (c: CollabConfig, k: string) => (c[k] ?? "").trim();

/** Fields each kind keeps, so a form can't store anything else. */
export const CONFIG_FIELDS: Record<CollabKind, string[]> = {
  jira: ["deployment", "baseUrl", "email", "tokenEnv", "project", "issueType", "labels", "dueDate", "detail"],
  servicenow: ["instance", "authMode", "username", "passwordEnv", "tokenEnv", "poamTable", "assignmentGroup", "category", "changes", "detail"],
  teams: ["cloud", "webhookEnv", "events", "detail"],
  sharepoint: ["cloud", "tenantId", "clientId", "secretEnv", "scope", "siteUrl", "library", "folder", "allowUpload"],
};

export function cleanConfig(kind: CollabKind, input: Record<string, unknown>): CollabConfig {
  const out: CollabConfig = {};
  for (const k of CONFIG_FIELDS[kind]) { const x = input[k]; if (typeof x === "string" && x.trim()) out[k] = x.trim().slice(0, 500); }
  if (out.baseUrl) out.baseUrl = out.baseUrl.replace(/\/+$/, "");
  if (out.instance) out.instance = out.instance.replace(/\/+$/, "");
  if (out.siteUrl) out.siteUrl = out.siteUrl.replace(/\/+$/, "");
  if (out.folder) out.folder = out.folder.replace(/^\/+|\/+$/g, "");
  return out;
}

/** How much of a record leaves RAMP: "summary" (the default) is its title and tracking fields; "full" adds descriptions. */
export const DETAIL = ["summary", "full"] as const;
const detailOf = (c: CollabConfig) => (c.detail === "full" ? "full" : "summary");

/* ---------- Settings checks ---------- */

export const TEAMS_EVENTS = ["review_submitted", "review_decided", "ato_decision", "poam_closure", "change_requested"] as const;
export type TeamsEvent = (typeof TEAMS_EVENTS)[number];
export const TEAMS_EVENT_LABEL: Record<TeamsEvent, string> = {
  review_submitted: "A review or sign-off is waiting on someone (submitted or moved to the next stage)",
  review_decided: "A review was approved at its last stage, or returned",
  ato_decision: "An authorization decision was recorded",
  poam_closure: "A POA&M closure is waiting for validation",
  change_requested: "A change request was opened",
};
export const teamsEvents = (c: CollabConfig): TeamsEvent[] => v(c, "events").split(/[\s,]+/).filter((e): e is TeamsEvent => isOneOf(TEAMS_EVENTS, e));

export function configProblems(kind: CollabKind, c: CollabConfig): string[] {
  const out: string[] = [];
  const secret = (k: string, what: string) => { if (!SECRET_ENV.test(v(c, k))) out.push(`${what} is read from a server environment variable whose name starts with RMF_INTEG_ (secrets are never stored in the database).`); };
  if (kind === "jira") {
    if (!isOneOf(["cloud", "datacenter"], v(c, "deployment"))) out.push("Choose Jira Cloud or Jira Data Center.");
    if (!HTTPS_BASE.test(v(c, "baseUrl"))) out.push("The Jira base URL is https://<your site> (with a context path such as /jira if your Data Center uses one).");
    if (v(c, "deployment") === "cloud" && !/^[^\s@]+@[^\s@]+$/.test(v(c, "email"))) out.push("Jira Cloud signs in with the account's email address and an API token: enter the email address.");
    secret("tokenEnv", v(c, "deployment") === "cloud" ? "The API token" : "The personal access token");
    if (!/^[A-Z][A-Z0-9_]{0,49}$/.test(v(c, "project"))) out.push("Enter the project key (capital letters, digits and underscores, such as SEC).");
    if (v(c, "labels") && !v(c, "labels").split(/[\s,]+/).filter(Boolean).every((l) => /^[^\s]{1,255}$/.test(l))) out.push("Labels are words without spaces, separated by commas.");
  }
  if (kind === "servicenow") {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v(c, "instance"))) out.push("The instance URL is https://<instance>.service-now.com (or your host), without a path.");
    if (v(c, "authMode") === "bearer") secret("tokenEnv", "The OAuth access token");
    else { if (!v(c, "username")) out.push("Enter the integration user's name."); secret("passwordEnv", "The password"); }
    if (!isOneOf(["incident", "change_request"], v(c, "poamTable") || "incident")) out.push("POA&M items become incidents or change requests.");
  }
  if (kind === "teams") {
    if (v(c, "cloud") === "dod") out.push("Microsoft documents neither Workflows nor incoming webhooks for Teams in DoD tenants (bots only), so RAMP can't post there. Use email notices instead.");
    else if (!isOneOf(["commercial", "gcc", "gcchigh"], v(c, "cloud"))) out.push("Choose the Microsoft 365 cloud.");
    secret("webhookEnv", "The webhook URL (it carries its own signature, so it is a secret)");
    if (!teamsEvents(c).length) out.push("Choose at least one event to post.");
  }
  if (kind === "sharepoint") {
    if (!isOneOf(Object.keys(GRAPH_CLOUDS), v(c, "cloud"))) out.push("Choose the Microsoft 365 cloud.");
    else if (!GRAPH_CLOUDS[v(c, "cloud")]?.scope && !/^https:\/\/[a-z0-9.-]+\/\.default$/i.test(v(c, "scope"))) out.push("Microsoft's pages don't state the Graph token scope for GCC High or DoD: enter the scope your tenant uses (https://<graph host>/.default).");
    if (!/^[0-9a-f-]{36}$/i.test(v(c, "tenantId")) || !/^[0-9a-f-]{36}$/i.test(v(c, "clientId"))) out.push("Enter the tenant and client IDs (GUIDs) of the app registration.");
    secret("secretEnv", "The client secret");
    if (!siteParts(v(c, "siteUrl"))) out.push("The site URL is https://<tenant>.sharepoint.com/sites/<site> (or .sharepoint.us), or a OneDrive URL ending in /personal/<user>.");
    if (v(c, "folder") && !/^[^\\:*?"<>|#%]{1,400}$/.test(v(c, "folder"))) out.push("The folder is a path inside the library, such as RAMP/Evidence, without \\ : * ? \" < > | # %.");
  }
  return out;
}

/** The SharePoint (or OneDrive) host and server-relative path of a site URL. */
export function siteParts(url: string): { host: string; path: string } | null {
  const m = /^https:\/\/([a-z0-9-]+(?:-my)?\.sharepoint\.(?:com|us))(\/(?:sites|teams|personal)\/[\w.-]+)$/i.exec(url.trim());
  return m?.[1] && m[2] ? { host: m[1].toLowerCase(), path: m[2] } : null;
}

/* ---------- Hosts ---------- */

/** Every https URL a target calls, for the allow-list check. `webhook` is the Teams URL read from the environment. */
export function targetUrls(kind: CollabKind, c: CollabConfig, webhook?: string): string[] {
  if (kind === "jira") return [v(c, "baseUrl")].filter(Boolean);
  if (kind === "servicenow") return [v(c, "instance")].filter(Boolean);
  if (kind === "teams") return webhook ? [webhook] : [];
  const g = GRAPH_CLOUDS[v(c, "cloud")], site = siteParts(v(c, "siteUrl"));
  return [...(g ? [g.login, g.graph] : []), ...(site ? [`https://${site.host}`] : [])];
}

/* ---------- What a record says when it leaves ---------- */

export type PoamOut = {
  id: number; system: string; acronym: string | null; weakness: string; description: string; remediation: string; control: string | null;
  severity: string | null; status: string; due: string | null; url: string | null;
};
export type ChangeOut = { id: number; system: string; acronym: string | null; title: string; description: string; emergency: boolean; impact: string | null; url: string | null };

const sysLabel = (x: { system: string; acronym: string | null }) => x.acronym || x.system;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function poamSummary(p: PoamOut) { return clip(`[RAMP POA&M #${p.id}] ${sysLabel(p)}: ${p.weakness}`.replace(/\s+/g, " "), 254); }

/** The plain-text body sent with a POA&M item. */
export function poamText(p: PoamOut, c: CollabConfig) {
  const lines = [
    `POA&M item #${p.id} on ${p.system}${p.acronym ? ` (${p.acronym})` : ""}.`,
    p.control ? `Control: ${p.control}` : "", p.severity ? `Severity: ${p.severity}` : "", `Status in RAMP: ${p.status}`, p.due ? `Scheduled completion: ${p.due}` : "",
  ];
  if (detailOf(c) === "full") lines.push("", p.description ? `Weakness:\n${p.description}` : "", p.remediation ? `\nRemediation plan:\n${p.remediation}` : "");
  lines.push("", p.url ? `Track it in RAMP: ${p.url}` : "Track it in RAMP.", "Closure is approved in RAMP; closing this ticket does not close the POA&M item.");
  return lines.filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== "")).join("\n").trim();
}

export function changeText(x: ChangeOut, c: CollabConfig) {
  const lines = [`Change request #${x.id} on ${x.system}${x.acronym ? ` (${x.acronym})` : ""}${x.emergency ? " (emergency)" : ""}.`, x.impact ? `Security impact (CM-4): ${x.impact}` : ""];
  if (detailOf(c) === "full" && x.description) lines.push("", x.description);
  lines.push("", x.url ? `Track it in RAMP: ${x.url}` : "Track it in RAMP.");
  return lines.filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== "")).join("\n").trim();
}

/* ---------- Jira ---------- */

export function jiraAuth(c: CollabConfig, token: string) {
  return v(c, "deployment") === "cloud" ? `Basic ${Buffer.from(`${v(c, "email")}:${token}`).toString("base64")}` : `Bearer ${token}`;
}

export function jiraIssueBody(c: CollabConfig, p: PoamOut) {
  const labels = v(c, "labels").split(/[\s,]+/).filter(Boolean);
  return {
    fields: {
      project: { key: v(c, "project") }, summary: poamSummary(p), description: poamText(p, c), issuetype: { name: v(c, "issueType") || "Task" },
      ...(labels.length ? { labels } : {}), ...(c.dueDate === "1" && p.due && /^\d{4}-\d{2}-\d{2}/.test(p.due) ? { duedate: p.due.slice(0, 10) } : {}),
    },
  };
}

export type ExtState = "open" | "in_progress" | "done" | "cancelled";
export type ExtStatus = { status: string; state: ExtState; approval: string | null; closedAt: string | null };

export function jiraCreated(j: unknown, base: string): { id: string; key: string; url: string } {
  if (!isRecord(j) || typeof j.key !== "string" || !/^[A-Z][A-Z0-9_]*-\d+$/.test(j.key)) throw new Error("Jira didn't return the new issue's key.");
  return { id: typeof j.id === "string" ? j.id : j.key, key: j.key, url: `${base}/browse/${j.key}` };
}

export function jiraStatus(j: unknown): ExtStatus {
  const f = isRecord(j) && isRecord(j.fields) ? j.fields : null;
  const st = f && isRecord(f.status) ? f.status : null;
  if (!st || typeof st.name !== "string") throw new Error("Jira's reply has no status for the issue.");
  const cat = isRecord(st.statusCategory) ? st.statusCategory.key : null;
  const res = f && isRecord(f.resolution) && typeof f.resolution.name === "string" ? f.resolution.name : null;
  const state: ExtState = cat === "done" ? (res && /won'?t|cancel|duplicate|declin|reject/i.test(res) ? "cancelled" : "done") : cat === "indeterminate" ? "in_progress" : "open";
  return { status: res && cat === "done" ? `${st.name} (${res})` : st.name, state, approval: null, closedAt: f && typeof f.resolutiondate === "string" ? f.resolutiondate : null };
}

/** Jira's error reply ({ errorMessages, errors }) as one line, for a refused create. */
export function jiraErrors(j: unknown): string {
  if (!isRecord(j)) return "";
  const msgs = Array.isArray(j.errorMessages) ? j.errorMessages.filter((x): x is string => typeof x === "string") : [];
  const fields = isRecord(j.errors) ? Object.entries(j.errors).map(([k, x]) => `${k}: ${String(x)}`) : [];
  return [...msgs, ...fields].join("; ").slice(0, 400);
}

/* ---------- ServiceNow ---------- */

export const SN_TABLES = ["incident", "change_request"] as const;
export type SnTable = (typeof SN_TABLES)[number];
export const snPoamTable = (c: CollabConfig): SnTable => (c.poamTable === "change_request" ? "change_request" : "incident");

export function snAuth(c: CollabConfig, secret: string) {
  return v(c, "authMode") === "bearer" ? `Bearer ${secret}` : `Basic ${Buffer.from(`${v(c, "username")}:${secret}`).toString("base64")}`;
}

/** Severity to the base system's urgency and impact (1 High, 2 Medium, 3 Low). */
const SN_LEVEL: Record<string, string> = { "Very High": "1", High: "1", Moderate: "2", Medium: "2", Low: "3", "Very Low": "3" };

export function snPoamBody(c: CollabConfig, p: PoamOut): Record<string, string> {
  const lvl = (p.severity && SN_LEVEL[p.severity]) || "2";
  const table = snPoamTable(c);
  return {
    short_description: clip(poamSummary(p), 160), description: poamText(p, c), correlation_id: `RAMP-POAM-${p.id}`, correlation_display: "RAMP",
    ...(table === "incident" ? { urgency: lvl, impact: lvl } : { type: "normal", justification: `Remediates POA&M item #${p.id} (${p.severity ?? "unrated"}).` }),
    ...(v(c, "assignmentGroup") ? { assignment_group: v(c, "assignmentGroup") } : {}), ...(v(c, "category") ? { category: v(c, "category") } : {}),
  };
}

export function snChangeBody(c: CollabConfig, x: ChangeOut): Record<string, string> {
  return {
    short_description: clip(`[RAMP change #${x.id}] ${sysLabel(x)}: ${x.title}`.replace(/\s+/g, " "), 160), description: changeText(x, c), type: x.emergency ? "emergency" : "normal",
    correlation_id: `RAMP-CHANGE-${x.id}`, correlation_display: "RAMP", ...(v(c, "assignmentGroup") ? { assignment_group: v(c, "assignmentGroup") } : {}),
  };
}

const fieldOf = (r: Record<string, unknown>, k: string) => {
  const x = r[k];
  if (isRecord(x)) return { value: x.value == null ? "" : String(x.value), display: x.display_value == null ? "" : String(x.display_value) };
  return { value: x == null ? "" : String(x), display: x == null ? "" : String(x) };
};

export function snCreated(j: unknown, instance: string, table: SnTable): { id: string; key: string; url: string } {
  const r = isRecord(j) && isRecord(j.result) ? j.result : null;
  const id = r ? fieldOf(r, "sys_id").value : "", num = r ? fieldOf(r, "number").value : "";
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error(`ServiceNow didn't return the new ${table === "incident" ? "incident" : "change request"}'s sys_id.`);
  return { id, key: num || id, url: `${instance}/nav_to.do?uri=${encodeURIComponent(`${table}.do?sys_id=${id}`)}` };
}

export function snStatus(j: unknown, table: SnTable): ExtStatus {
  const r = isRecord(j) && isRecord(j.result) ? j.result : null;
  if (!r) throw new Error("ServiceNow didn't return the record (expecting { \"result\": { ... } }).");
  const st = fieldOf(r, "state"), ap = fieldOf(r, "approval"), closed = fieldOf(r, "closed_at").value || null;
  const n = Number(st.value);
  const state: ExtState = table === "incident"
    ? (n === 8 ? "cancelled" : n === 6 || n === 7 ? "done" : n === 1 ? "open" : "in_progress")
    : (n === 4 ? "cancelled" : n === 3 ? "done" : n === -5 ? "open" : "in_progress");
  return { status: st.display || st.value || "Unknown", state, approval: table === "change_request" ? (ap.value || null) : null, closedAt: closed };
}

/* ---------- Teams ---------- */

export type Notice = { event: TeamsEvent; title: string; facts: [string, string][]; detail?: string; url: string | null };

/** The Adaptive Card message a Teams webhook takes. The link is in the text as well, since Workflows may not draw buttons. */
export function teamsMessage(n: Notice, c: CollabConfig, banner: string) {
  const mark = banner ? [{ type: "TextBlock", text: banner, weight: "Bolder", horizontalAlignment: "Center", wrap: true }] : [];
  const body = [
    ...mark,
    { type: "TextBlock", text: n.title, weight: "Bolder", size: "Medium", wrap: true },
    ...(n.facts.length ? [{ type: "FactSet", facts: n.facts.map(([title, value]) => ({ title, value })) }] : []),
    ...(detailOf(c) === "full" && n.detail ? [{ type: "TextBlock", text: n.detail, wrap: true }] : []),
    { type: "TextBlock", text: n.url ? `[Open in RAMP](${n.url})` : "Open RAMP to act on it.", wrap: true },
    ...mark,
  ];
  return {
    type: "message",
    attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: {
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", body,
      ...(n.url ? { actions: [{ type: "Action.OpenUrl", title: "Open in RAMP", url: n.url }] } : {}),
    } }],
  };
}

/** The text of a notice, for the spillage screen before it is sent. */
export const noticeText = (n: Notice, c: CollabConfig) => [n.title, ...n.facts.flat(), detailOf(c) === "full" ? n.detail ?? "" : ""].join("\n");

/* ---------- SharePoint / OneDrive ---------- */

export type DriveItem = { id: string; name: string; size: number; folder: boolean; modified: string | null; webUrl: string | null; downloadUrl: string | null; by: string | null };

export function driveItems(j: unknown): { items: DriveItem[]; next: string | null } {
  if (!isRecord(j) || !Array.isArray(j.value)) throw new Error("Microsoft Graph didn't return a list of files (expecting { \"value\": [...] }).");
  const items: DriveItem[] = [];
  for (const x of j.value) {
    if (!isRecord(x) || typeof x.id !== "string" || typeof x.name !== "string") continue;
    const by = isRecord(x.lastModifiedBy) && isRecord(x.lastModifiedBy.user) && typeof x.lastModifiedBy.user.displayName === "string" ? x.lastModifiedBy.user.displayName : null;
    const dl = x["@microsoft.graph.downloadUrl"];
    items.push({ id: x.id, name: x.name, size: typeof x.size === "number" ? x.size : 0, folder: isRecord(x.folder), modified: typeof x.lastModifiedDateTime === "string" ? x.lastModifiedDateTime : null,
      webUrl: typeof x.webUrl === "string" ? x.webUrl : null, downloadUrl: typeof dl === "string" ? dl : null, by });
  }
  const next = j["@odata.nextLink"];
  return { items, next: typeof next === "string" ? next : null };
}

/** The document library named in the settings (default "Documents"), from GET /sites/{id}/drives. */
export function pickDrive(j: unknown, name: string): { id: string; name: string } {
  if (!isRecord(j) || !Array.isArray(j.value)) throw new Error("Microsoft Graph didn't return the site's document libraries.");
  const want = (name || "Documents").toLowerCase();
  const all = j.value.filter(isRecord).map((d) => ({ id: typeof d.id === "string" ? d.id : "", name: typeof d.name === "string" ? d.name : "" })).filter((d) => d.id);
  const hit = all.find((d) => d.name.toLowerCase() === want) ?? (want === "documents" ? all.find((d) => /^(documents|shared documents)$/i.test(d.name)) : undefined);
  if (!hit) throw new Error(`The site has no library named "${name || "Documents"}". Libraries: ${all.map((d) => d.name).join(", ") || "none visible to the app"}.`);
  return hit;
}

/** A drive path for Graph's path addressing: each segment encoded, slashes kept. */
export const drivePath = (...parts: string[]) => parts.flatMap((p) => p.split("/")).filter(Boolean).map(encodeURIComponent).join("/");

/** A file name that RAMP accepts and SharePoint allows. */
export function spFileName(name: string) {
  const clean = name.replace(/["*:<>?/\\|#%]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 200);
  return clean || "file";
}
