// Paging the audit log on screen: newest first, a page at a time, keyed by entry id. Pure.

export const AUDIT_PAGE = 200;

/** The id below which the next page starts, from ?before= (0 or junk means the newest page). */
export const pageStart = (v: string | undefined) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };

/** Rows fetched with LIMIT AUDIT_PAGE + 1: the page to show, and where an "Older" link starts (null on the last page). */
export function pageOf<T extends { id: number }>(rows: T[], size = AUDIT_PAGE): { rows: T[]; older: number | null } {
  const page = rows.slice(0, size);
  return { rows: page, older: rows.length > size && page.length ? page[page.length - 1].id : null };
}

/** The query string for a page link, keeping the filter. */
export function pageHref(base: string, q: string, before: number | null) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (before) p.set("before", String(before));
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}
