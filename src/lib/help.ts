import "server-only";
// In-app help (help-core.ts): the README and docs/*.md, read from the app folder and cached until the file changes.
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import { DOCS, topics, anchorsIn, resolveLink, helpFor, type Topic } from "./help-core";

const cache = new Map<string, { mtime: number; topics: Topic[] }>();

/** A document's topics, or none when its file isn't in this installation. */
export function docTopics(key: string): Topic[] {
  const d = DOCS.find((x) => x.key === key);
  if (!d) return [];
  const file = path.join(APP_ROOT, d.file);
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return []; }
  const hit = cache.get(key);
  if (hit && hit.mtime === st.mtimeMs) return hit.topics;
  const t = topics(key, fs.readFileSync(file, "utf8"));
  cache.set(key, { mtime: st.mtimeMs, topics: t });
  return t;
}

export const allTopics = () => DOCS.flatMap((d) => docTopics(d.key));

/** Topic ids and the anchors inside each, for resolving links. */
export const linkIndex = () => allTopics().map((t) => ({ doc: t.doc, id: t.id, anchors: anchorsIn(t) }));

/** The help page for an app page's path, or null when it has no topic of its own. */
export function helpPageFor(pathname: string): string | null {
  const anchor = helpFor(pathname);
  if (!anchor) return null;
  const r = resolveLink(`#${anchor}`, "readme", linkIndex());
  return r.kind === "help" && r.href !== "/help/readme" ? r.href : null;
}
