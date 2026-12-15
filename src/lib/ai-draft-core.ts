// Pure logic for drafting implementation statements with a model server the administrator approved: the address check,
// what is sent (the control and the system's own description, nothing else), and reading the answer. No database or
// network access. The server speaks the OpenAI-compatible chat completions API (POST <address>/chat/completions), which
// self-hosted servers such as vLLM, llama.cpp's server, Ollama and LM Studio offer.

export type DraftInput = {
  control: { label: string; title: string; statement: string };
  system: { name: string; type: string; description: string; boundary: string; environment: string };
  impl: { status: string; responsibleRole: string; controlType: string; inheritedFrom: string | null };
  /** The statement in the box now, if any: the model improves it instead of starting over. */
  current: string;
};
export type ChatMessage = { role: "system" | "user"; content: string };

/** Longest text kept from any one field, and the longest draft accepted back. */
const FIELD_MAX = 4000;
export const DRAFT_MAX = 6000;
/** Drafts per person in the window below; a model server is a shared, slow resource. */
export const DRAFT_LIMIT = 20;
export const DRAFT_WINDOW_MS = 10 * 60_000;

const loopback = (h: string) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(h);

/** The model server's base address as saved: https, or http only on this machine. Returns the cleaned address or a problem. */
export function checkAiUrl(raw: string): { url: string } | { problem: string } {
  const url = raw.trim().replace(/\/+$/, "").replace(/\/chat\/completions$/i, "");
  if (!url) return { url: "" };
  let p: URL;
  try { p = new URL(url); } catch { return { problem: "The model server address is not a URL." }; }
  if (p.username || p.password) return { problem: "Put no user name or password in the address; set RMF_AI_API_KEY on the server instead." };
  if (p.protocol !== "https:" && !(p.protocol === "http:" && loopback(p.hostname))) return { problem: "The model server address must use https:// (http:// only for a server on this machine)." };
  if (p.search || p.hash) return { problem: "The model server address takes no query or fragment." };
  return { url };
}

/** A model name as the server knows it: letters, digits and the punctuation model names use. */
export const checkModel = (m: string) => /^[A-Za-z0-9._:/@+-]{1,200}$/.test(m.trim());

const clip = (s: string) => (s ?? "").replace(/\r\n?/g, "\n").trim().slice(0, FIELD_MAX);

export const SYSTEM_PROMPT = [
  "You draft control implementation statements for a system security plan (NIST SP 800-18 and SP 800-53).",
  "Write how this system implements the control: who does what, how, where and how often, in plain present tense.",
  "Use only the facts given. Where a fact the statement needs is missing, write it as [TO CONFIRM: what is needed] instead of inventing it.",
  "Cover each part of the control statement. No headings, no markdown, no preamble: answer with the statement text only, about 80 to 250 words.",
].join(" ");

/** The messages sent for one draft. Only what is passed in here leaves the server. */
export function draftMessages(d: DraftInput): ChatMessage[] {
  const lines = [
    `Control: ${clip(d.control.label)} ${clip(d.control.title)}`,
    `Control statement:\n${clip(d.control.statement)}`,
    "",
    `System: ${clip(d.system.name)} (${clip(d.system.type) || "type not given"})`,
    d.system.description.trim() && `Description: ${clip(d.system.description)}`,
    d.system.boundary.trim() && `Boundary: ${clip(d.system.boundary)}`,
    d.system.environment.trim() && `Environment: ${clip(d.system.environment)}`,
    "",
    `Implementation status: ${clip(d.impl.status)}`,
    d.impl.responsibleRole.trim() && `Responsible role: ${clip(d.impl.responsibleRole)}`,
    `Control type: ${clip(d.impl.controlType)}${d.impl.inheritedFrom ? `, inherited from ${clip(d.impl.inheritedFrom)}` : ""}`,
    d.current.trim() ? `\nCurrent draft to improve (keep its facts):\n${clip(d.current)}` : "",
  ].filter((l): l is string => typeof l === "string");
  return [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() }];
}

/** The request body for the chat completions call. */
export const completionBody = (model: string, messages: ChatMessage[]) => ({ model, messages, temperature: 0.2, max_tokens: 800, stream: false });

/** The draft text from a chat completions answer, cleaned for the statement box; a problem when there is none. */
export function draftFromAnswer(body: unknown): { text: string } | { problem: string } {
  const choice = (body as { choices?: { message?: { content?: unknown }; finish_reason?: string }[] } | null)?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    const err = (body as { error?: { message?: unknown } } | null)?.error?.message;
    return { problem: typeof err === "string" && err ? `The model server answered with an error: ${err.slice(0, 300)}` : "The model server's answer had no draft in it." };
  }
  let text = content.replace(/\r\n?/g, "\n");
  // Some models think aloud between tags, or wrap the answer in a code fence; the statement is what is left.
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const fenced = /^\s*```[A-Za-z]*\n([\s\S]*?)\n```\s*$/.exec(text);
  if (fenced) text = fenced[1] ?? "";
  text = text.replace(/^\s*(implementation statement|statement)\s*:\s*/i, "").trim();
  if (!text) return { problem: "The model server's answer had no draft in it." };
  return { text: text.length > DRAFT_MAX ? text.slice(0, DRAFT_MAX).trimEnd() : text };
}

/** Sliding-window limit: given the times of a person's recent drafts, whether one more is allowed now, and the times to keep. */
export function rateCheck(times: number[], now: number): { ok: boolean; keep: number[] } {
  const keep = times.filter((t) => now - t < DRAFT_WINDOW_MS);
  if (keep.length >= DRAFT_LIMIT) return { ok: false, keep };
  return { ok: true, keep: [...keep, now] };
}
