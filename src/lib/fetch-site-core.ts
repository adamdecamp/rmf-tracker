/**
 * Whether a browser says the request came from another site (a link or image on someone else's page). A GET that also
 * records something should record it only when this is false: the session cookie is SameSite=Lax, so a top-level link
 * from another site still carries it. Browsers too old to send Sec-Fetch-Site, and tools that aren't browsers, count as
 * not cross-site.
 */
export function fromOtherSite(headers: Headers): boolean {
  const site = (headers.get("sec-fetch-site") ?? "").toLowerCase();
  return site === "cross-site" || site === "same-site";
}
