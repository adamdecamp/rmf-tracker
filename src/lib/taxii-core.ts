// TAXII 2.1 (OASIS, 2021) client pieces: URLs, media type and response parsing. Pure.
//
// Only the read side is used: GET {api-root}/collections/ to list collections, and
// GET {api-root}/collections/{id}/objects/ with added_after, limit and next to page through objects. Each page is an
// envelope { more, next, objects }; the X-TAXII-Date-Added-First / -Last headers give the date_added range of the
// page, and the -Last value is the cursor (added_after) for the next pull.

export const TAXII_MEDIA = "application/taxii+json;version=2.1";
export const AUTHS = ["none", "basic", "bearer"] as const;
export type TaxiiAuth = (typeof AUTHS)[number];

/** An API root URL: https, no credentials, query or fragment, ending in "/". */
export function apiRoot(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new Error("Enter the API root as a full URL, such as https://taxii.example.org/api1/."); }
  if (u.protocol !== "https:") throw new Error("A TAXII API root must use HTTPS.");
  if (u.username || u.password) throw new Error("Don't put credentials in the URL: set them in environment variables.");
  if (u.search || u.hash) throw new Error("The API root has no query or fragment.");
  return u.toString().replace(/\/?$/, "/");
}

/** A collection ID: the spec makes it a UUID; anything else is refused rather than put into a URL. */
export function collectionId(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v)) throw new Error("A TAXII collection ID is a UUID, such as 91a7b528-80eb-42ed-a74d-c6fbd5a26116.");
  return v;
}

export function objectsUrl(root: string, collection: string, x: { addedAfter?: string | null; next?: string | null; limit?: number }) {
  const u = new URL(`collections/${collection}/objects/`, root);
  if (x.addedAfter) u.searchParams.set("added_after", x.addedAfter);
  if (x.limit) u.searchParams.set("limit", String(x.limit));
  if (x.next) u.searchParams.set("next", x.next);
  return u.toString();
}

export const collectionsUrl = (root: string) => new URL("collections/", root).toString();

/** A TAXII timestamp, as the server sent it (kept verbatim so the server compares its own format). */
export const taxiiTime = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v.trim()) ? v.trim() : null);

export function parseEnvelope(j: unknown): { objects: Record<string, unknown>[]; more: boolean; next: string | null } {
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("The server did not return a TAXII envelope.");
  const e = j as { objects?: unknown; more?: unknown; next?: unknown };
  if (e.objects !== undefined && !Array.isArray(e.objects)) throw new Error("The envelope's objects is not a list.");
  const objects = ((e.objects as unknown[]) ?? []).filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o));
  const next = typeof e.next === "string" && e.next.length <= 1000 ? e.next : null;
  return { objects, more: e.more === true, next };
}

export function parseCollections(j: unknown): { id: string; title: string; description: string; canRead: boolean }[] {
  const list = (j as { collections?: unknown })?.collections;
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new Error("The server's collections response is not a list.");
  return list.filter((c) => c && typeof c === "object").map((c: Record<string, unknown>) => ({
    id: String(c.id ?? ""), title: String(c.title ?? ""), description: String(c.description ?? "").slice(0, 500), canRead: c.can_read === true,
  }));
}

/** The Authorization header for a feed, from secrets the caller read out of the environment. */
export function authHeader(auth: TaxiiAuth, user: string | null, secret: string | null): Record<string, string> {
  if (auth === "none") return {};
  if (!secret) throw new Error("The feed's secret is not set.");
  if (auth === "bearer") return { Authorization: `Bearer ${secret}` };
  if (!user) throw new Error("Basic authentication needs a user name.");
  return { Authorization: `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}` };
}
