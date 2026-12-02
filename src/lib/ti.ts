import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { parseStixBundle, isNewer, type TiObject } from "./stix-core";
import { apiRoot, collectionId, objectsUrl, collectionsUrl, parseEnvelope, parseCollections, authHeader, taxiiTime, TAXII_MEDIA, AUTHS, type TaxiiAuth } from "./taxii-core";
import { guardedFetch, request, type Fetcher } from "./integ-connectors";
export * from "./stix-core";
export { AUTHS as TAXII_AUTHS } from "./taxii-core";

export type TiRow = Omit<TiObject, "cves" | "attack_ids" | "labels"> & { id: number; cves: string; attack_ids: string; labels: string; source_file: string; imported_at: string };
export type TiFeed = { id: number; name: string; api_root: string; collection_id: string; auth: TaxiiAuth; username: string; secret_env: string; added_after: string | null; schedule_hours: number | null;
  enabled: number; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; last_result: string | null; created_at: string; objects: number };

export const tiObjects = (type: string) => all<TiRow>(`SELECT * FROM ti_objects ${type ? "WHERE type = ?" : ""} ORDER BY COALESCE(modified, imported_at) DESC LIMIT 1000`, ...(type ? [type] : []));
export const tiCounts = () => all<{ type: string; n: number }>("SELECT type, COUNT(*) n FROM ti_objects GROUP BY type ORDER BY type");

/** Intelligence that names any of these CVEs: context for a finding, shown with its source and dates. */
export function tiForCves(cves: string[]) {
  if (!cves.length) return [];
  return all<TiRow>(`SELECT DISTINCT t.* FROM ti_objects t, json_each(t.cves) c WHERE c.value IN (${cves.map(() => "?").join(",")}) ORDER BY COALESCE(t.modified, t.imported_at) DESC LIMIT 20`, ...cves.map((c) => c.toUpperCase()));
}

/** Store parsed objects: a newer version replaces the stored one; an older or equal one is ignored. */
function storeObjects(objects: TiObject[], src: { label: string; bundleId: string; sha: string; by: number | null }) {
  let added = 0, updated = 0, older = 0;
  tx(() => { for (const o of objects) {
    const cur = get<{ modified: string | null }>("SELECT modified FROM ti_objects WHERE stix_id = ?", o.stix_id);
    const vals = [o.type, o.spec_version, o.name, o.description, o.created, o.modified, o.valid_from, o.valid_until, JSON.stringify(o.cves), JSON.stringify(o.attack_ids), o.pattern, o.pattern_type, o.confidence, JSON.stringify(o.labels), o.marking, src.label.slice(0, 200), src.bundleId, src.sha, src.by];
    if (!cur) { run(`INSERT INTO ti_objects(type, spec_version, name, description, created, modified, valid_from, valid_until, cves, attack_ids, pattern, pattern_type, confidence, labels, marking, source_file, bundle_id, file_sha256, imported_by, stix_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...vals, o.stix_id); added++; }
    else if (isNewer(o.modified, cur.modified)) { run(`UPDATE ti_objects SET type = ?, spec_version = ?, name = ?, description = ?, created = ?, modified = ?, valid_from = ?, valid_until = ?, cves = ?, attack_ids = ?, pattern = ?, pattern_type = ?, confidence = ?, labels = ?, marking = ?, source_file = ?, bundle_id = ?, file_sha256 = ?, imported_by = ?, imported_at = datetime('now') WHERE stix_id = ?`, ...vals, o.stix_id); updated++; }
    else older++;
  } });
  return { added, updated, older };
}

/** Import a STIX 2.1 bundle (administrators). */
export function importBundle(u: User, file: { name: string; data: Buffer }) {
  if (!u.is_admin) throw new Error("Only an administrator imports threat intelligence.");
  let doc: unknown;
  try { doc = JSON.parse(file.data.toString("utf8").replace(/^﻿/, "")); } catch { throw new Error("The file is not valid JSON."); }
  const r = parseStixBundle(doc);
  if (!r.objects.length) throw new Error(`Nothing was imported. ${r.errors.slice(0, 5).join(" ")}`);
  const sha = crypto.createHash("sha256").update(file.data).digest("hex");
  const { added, updated, older } = storeObjects(r.objects, { label: file.name, bundleId: r.bundleId, sha, by: u.id });
  const skipped = Object.entries(r.skipped).map(([k, n]) => `${n} ${k}`).join(", ");
  audit(u, "Imported STIX bundle", { entity: "ti_bundle", id: r.bundleId || undefined, details: { file: file.name.slice(0, 200), sha256: sha, added, updated, older, skipped: r.skipped, problems: r.errors.length } });
  return `Imported STIX 2.1 bundle: ${added} object(s) added, ${updated} updated to a newer version${older ? `, ${older} not newer than what is stored` : ""}.${skipped ? ` Not read: ${skipped}.` : ""}${r.errors.length ? ` ${r.errors.length} problem(s): ${r.errors.slice(0, 3).join(" ")}` : ""}`;
}

/* ---------- TAXII 2.1 feeds ---------- */

const ADMIN = (u: User | null) => { if (u && !u.is_admin) throw new Error("Only an administrator manages TAXII feeds."); };
const SECRET_ENV = /^RMF_INTEG_[A-Z0-9_]{1,60}$/;
const label = (name: string) => `TAXII: ${name}`;

export const tiFeeds = () => all<TiFeed>("SELECT f.*, (SELECT COUNT(*) FROM ti_objects o WHERE o.source_file = 'TAXII: ' || f.name) objects FROM ti_feeds f ORDER BY f.name");
export const tiFeed = (id: number) => tiFeeds().find((f) => f.id === id) ?? null;

export function saveFeed(u: User, x: { name: string; api_root: string; collection_id: string; auth: string; username: string; secret_env: string; schedule_hours: string }) {
  ADMIN(u);
  const name = x.name.trim().slice(0, 100);
  if (!name) throw new Error("Give the feed a name.");
  const root = apiRoot(x.api_root), coll = collectionId(x.collection_id);
  const auth = AUTHS.find((a) => a === x.auth);
  if (!auth) throw new Error("Authentication: choose none, basic or bearer.");
  const env = x.secret_env.trim();
  if (auth !== "none" && !SECRET_ENV.test(env)) throw new Error("Set the secret to the name of an environment variable that starts with RMF_INTEG_ (secrets are never stored in the database).");
  if (auth === "basic" && !x.username.trim()) throw new Error("Basic authentication needs a user name.");
  const hours = x.schedule_hours.trim() ? Number(x.schedule_hours) : null;
  if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > 168)) throw new Error("Pull every 1 to 168 hours, or leave it blank for manual pulls only.");
  if (get("SELECT 1 AS x FROM ti_feeds WHERE api_root = ? AND collection_id = ?", root, coll)) throw new Error("That collection is already a feed.");
  if (get("SELECT 1 AS x FROM ti_feeds WHERE name = ?", name)) throw new Error(`A feed named ${name} already exists.`);
  const id = Number(run("INSERT INTO ti_feeds(name, api_root, collection_id, auth, username, secret_env, schedule_hours, created_by) VALUES (?,?,?,?,?,?,?,?)",
    name, root, coll, auth, auth === "basic" ? x.username.trim().slice(0, 200) : "", auth === "none" ? "" : env, hours, u.id).lastInsertRowid);
  audit(u, "Added TAXII feed", { entity: "ti_feed", id, details: { name, api_root: root, collection: coll, auth, schedule_hours: hours } });
  return id;
}

export function setFeedEnabled(u: User, id: number, on: boolean) {
  ADMIN(u);
  if (!run("UPDATE ti_feeds SET enabled = ? WHERE id = ?", on ? 1 : 0, id).changes) throw new Error("Feed not found.");
  audit(u, on ? "Enabled TAXII feed" : "Disabled TAXII feed", { entity: "ti_feed", id });
}

/** Delete a feed. The objects it brought stay, with the feed's name as their source. */
export function deleteFeed(u: User, id: number) {
  ADMIN(u);
  const f = get<{ name: string }>("SELECT name FROM ti_feeds WHERE id = ?", id);
  if (!f) throw new Error("Feed not found.");
  run("DELETE FROM ti_feeds WHERE id = ?", id);
  audit(u, "Deleted TAXII feed", { entity: "ti_feed", id, details: f });
}

/** Start again from the beginning of the collection on the next pull (objects already stored stay). */
export function resetFeedCursor(u: User, id: number) {
  ADMIN(u);
  if (!run("UPDATE ti_feeds SET added_after = NULL WHERE id = ?", id).changes) throw new Error("Feed not found.");
  audit(u, "Reset TAXII feed position", { entity: "ti_feed", id });
}

function headers(f: TiFeed) {
  let secret: string | null = null;
  if (f.auth !== "none") {
    if (!SECRET_ENV.test(f.secret_env)) throw new Error("The feed's secret setting is not an RMF_INTEG_ variable name.");
    secret = process.env[f.secret_env] ?? null;
    if (!secret) throw new Error(`The environment variable ${f.secret_env} is not set on the server.`);
  }
  return { Accept: TAXII_MEDIA, ...authHeader(f.auth, f.username || null, secret) };
}

/** List the API root's collections, to check the address, credentials and that the collection can be read. */
export async function checkFeed(u: User | null, id: number, fetcher: Fetcher = guardedFetch) {
  ADMIN(u);
  const f = tiFeed(id);
  if (!f) throw new Error("Feed not found.");
  const r = await request(fetcher, collectionsUrl(f.api_root), { headers: headers(f) }, "TAXII collections");
  const cols = parseCollections(await r.json());
  const mine = cols.find((c) => c.id.toLowerCase() === f.collection_id);
  if (!mine) return `Connected, but collection ${f.collection_id} is not among the ${cols.length} this account can see.`;
  return `Connected: collection "${mine.title || mine.id}" ${mine.canRead ? "can be read" : "is listed but this account cannot read it"}.`;
}

const PAGE = 500, MAX_PAGES = 100;

/**
 * Pull new objects from a feed, paging with "next". TAXII returns objects in date_added order, so each page is
 * stored as it arrives and the cursor (the server's X-TAXII-Date-Added-Last) saved with it: an interrupted pull keeps
 * what was stored and the next one continues. Stops after 100 pages; the next pull carries on.
 */
export async function pullFeed(u: User | null, id: number, fetcher: Fetcher = guardedFetch) {
  ADMIN(u);
  const f = tiFeed(id);
  if (!f) throw new Error("Feed not found.");
  if (!f.enabled) throw new Error("The feed is disabled.");
  run("UPDATE ti_feeds SET last_attempt_at = datetime('now') WHERE id = ?", id);
  const tot = { added: 0, updated: 0, older: 0, pages: 0 }, skipped: Record<string, number> = {}, problems: string[] = [];
  let cursor = f.added_after, next: string | null = null, more = true;
  try {
    while (more && tot.pages < MAX_PAGES) {
      const r = await request(fetcher, objectsUrl(f.api_root, f.collection_id, { addedAfter: f.added_after, next, limit: PAGE }), { headers: headers(f) }, "TAXII objects");
      const type = r.headers.get("content-type") ?? "";
      if (!/application\/(taxii|stix)\+json|application\/json/i.test(type)) throw new Error(`TAXII objects: the server answered with ${type.split(";")[0] || "no content type"}, not ${TAXII_MEDIA}.`);
      const env = parseEnvelope(await r.json());
      const parsed = parseStixBundle({ type: "bundle", id: "", objects: env.objects });
      for (const [k, n] of Object.entries(parsed.skipped)) skipped[k] = (skipped[k] ?? 0) + n;
      problems.push(...parsed.errors.filter((e) => !/no objects this app reads/.test(e)));
      const c = storeObjects(parsed.objects, { label: label(f.name), bundleId: `taxii:${f.collection_id}`, sha: "", by: u?.id ?? null });
      tot.added += c.added; tot.updated += c.updated; tot.older += c.older; tot.pages++;
      cursor = taxiiTime(r.headers.get("x-taxii-date-added-last")) ?? cursor;
      if (cursor) run("UPDATE ti_feeds SET added_after = ? WHERE id = ?", cursor, id);
      more = env.more && !!env.next; next = env.next;
    }
  } catch (e) { problems.unshift(e instanceof Error ? e.message : String(e)); }
  const failed = problems.length > 0 && tot.pages === 0;
  const notRead = Object.entries(skipped).map(([k, n]) => `${n} ${k}`).join(", ");
  const msg = `${failed ? "Pull failed" : "Pulled"}: ${tot.added} object(s) added, ${tot.updated} updated to a newer version${tot.older ? `, ${tot.older} not newer than stored` : ""} over ${tot.pages} page(s).${more && tot.pages >= MAX_PAGES ? " More remain; the next pull continues." : ""}${notRead ? ` Not read: ${notRead}.` : ""}${problems.length ? ` ${problems.slice(0, 3).join(" ")}` : ""}`;
  run(`UPDATE ti_feeds SET last_result = ?, last_error = ?${failed ? "" : ", last_success_at = datetime('now')"} WHERE id = ?`, msg.slice(0, 1000), problems[0]?.slice(0, 500) ?? null, id);
  audit(u, "Pulled TAXII feed", { entity: "ti_feed", id, details: { ...tot, cursor, problems: problems.length, scheduled: u ? undefined : true } });
  if (failed) throw new Error(msg);
  return msg;
}

/** Feeds due for a scheduled pull. */
export const dueFeeds = () => all<{ id: number; name: string }>("SELECT id, name FROM ti_feeds WHERE enabled = 1 AND schedule_hours > 0 AND (last_attempt_at IS NULL OR last_attempt_at <= datetime('now', '-' || schedule_hours || ' hours'))");
