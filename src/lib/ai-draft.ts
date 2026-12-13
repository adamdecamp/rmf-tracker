import "server-only";
import http from "node:http";
import https from "node:https";
import { getSetting, q } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getControl, statementText, type Param, type StatementItem } from "./catalog";
import { checkAiUrl, completionBody, draftFromAnswer, draftMessages, rateCheck, type ChatMessage } from "./ai-draft-core";
export * from "./ai-draft-core";

/**
 * Drafting implementation statements with a model server. Off until an administrator turns it on and names the server
 * (Settings & data); the server is called only when someone asks for a draft, and only with the control and the system's
 * own description. The API key, if the server needs one, comes from RMF_AI_API_KEY.
 */
export function aiConfig() {
  return {
    enabled: getSetting("ai_enabled") === "1",
    url: getSetting("ai_url") ?? "",
    model: getSetting("ai_model") ?? "",
    verifyTls: getSetting("ai_verify") !== "0",
    keySet: !!process.env.RMF_AI_API_KEY,
  };
}
export const aiReady = () => { const c = aiConfig(); return c.enabled && !!c.url && !!c.model; };

const MAX_ANSWER = 2 * 1024 * 1024;

/** One chat completions call to the configured server. Throws with a message fit to show the person. */
export async function chat(messages: ChatMessage[], o: { model?: string; url?: string } = {}): Promise<unknown> {
  const cfg = aiConfig();
  const checked = checkAiUrl(o.url ?? cfg.url);
  if ("problem" in checked) throw new Error(checked.problem);
  if (!checked.url) throw new Error("No model server address is set.");
  const u = new URL(`${checked.url}/chat/completions`);
  const payload = Buffer.from(JSON.stringify(completionBody(o.model ?? cfg.model, messages)));
  const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json", "Content-Length": String(payload.length) };
  if (process.env.RMF_AI_API_KEY) headers.Authorization = `Bearer ${process.env.RMF_AI_API_KEY}`;
  const lib = u.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(u, { method: "POST", headers, timeout: 120_000, ...(u.protocol === "https:" ? { rejectUnauthorized: cfg.verifyTls } : {}) }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (d: Buffer) => { size += d.length; if (size > MAX_ANSWER) { req.destroy(new Error("The model server's answer is too large.")); return; } parts.push(d); });
      res.on("end", () => {
        let body: unknown = null;
        try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { body = null; }
        if ((res.statusCode ?? 0) >= 400) {
          const m = (body as { error?: { message?: unknown } } | null)?.error?.message;
          reject(new Error(`The model server answered HTTP ${res.statusCode}${typeof m === "string" && m ? `: ${m.slice(0, 300)}` : ""}.`));
          return;
        }
        resolve(body);
      });
    });
    req.on("timeout", () => req.destroy(new Error("The model server did not answer within 2 minutes.")));
    req.on("error", (e) => reject(new Error(`Could not reach the model server at ${u.host}: ${e.message}`)));
    req.write(payload);
    req.end();
  });
}

/** A one-line request an administrator can send to check the address, model and key. */
export async function testAi() {
  const r = draftFromAnswer(await chat([{ role: "user", content: "Reply with the single word: ready" }]));
  if ("problem" in r) throw new Error(r.problem);
  return r.text.slice(0, 80);
}

const recent = new Map<number, number[]>();

/**
 * A draft statement for one control of one system, for the person to read, fix and save themselves: nothing is saved
 * here. Needs a role that may edit the control. Audited without the text.
 */
export async function draftStatement(u: User, systemId: number, controlId: string, current: string) {
  if (!aiReady()) throw new Error("Drafting with a model server is not turned on.");
  if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need a role that can edit this control to draft its statement.");
  const sys = await q.get<{ name: string; system_type: string; description: string; boundary: string; environment: string }>("SELECT * FROM systems WHERE id = ? AND disposed_at IS NULL", systemId);
  const row = await q.get<{ impl_status: string; responsible_role: string; control_type: string; param_values: string; provider: string | null }>(
    `SELECT sc.*, p.name AS provider FROM system_controls sc LEFT JOIN systems p ON p.id = sc.inherited_from WHERE sc.system_id = ? AND sc.control_id = ? AND sc.included = 1`, systemId, controlId);
  const c = getControl(controlId);
  if (!sys || !row || !c) throw new Error("This control is not selected for this system.");
  const now = Date.now(), rc = rateCheck(recent.get(u.id) ?? [], now);
  recent.set(u.id, rc.keep);
  if (!rc.ok) throw new Error("You have asked for many drafts in the last 10 minutes. Try again in a few minutes.");
  let values: Record<string, string> = {};
  try { values = JSON.parse(row.param_values || "{}"); } catch { values = {}; }
  const statement = statementText(JSON.parse(c.statement) as StatementItem | null, JSON.parse(c.params) as Param[], values);
  const messages = draftMessages({
    control: { label: c.label, title: c.title, statement },
    system: { name: sys.name, type: sys.system_type ?? "", description: sys.description ?? "", boundary: sys.boundary ?? "", environment: sys.environment ?? "" },
    impl: { status: row.impl_status, responsibleRole: row.responsible_role ?? "", controlType: row.control_type, inheritedFrom: row.provider },
    current,
  });
  const model = aiConfig().model;
  let r: ReturnType<typeof draftFromAnswer>;
  try { r = draftFromAnswer(await chat(messages)); } catch (e) {
    audit(u, "Asked for a statement draft", { system: systemId, entity: "control", id: controlId, details: { model, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) } });
    throw e;
  }
  audit(u, "Asked for a statement draft", { system: systemId, entity: "control", id: controlId, details: { model, ok: !("problem" in r), chars: "text" in r ? r.text.length : 0, improved: !!current.trim() } });
  if ("problem" in r) throw new Error(r.problem);
  return { text: r.text, model };
}
