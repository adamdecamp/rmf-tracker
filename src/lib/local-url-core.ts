/**
 * A same-site path for a redirect, with a flash parameter set (and any earlier ok/err dropped). Only the path, query
 * and fragment are kept, and leading slashes are collapsed: a path such as "/.//evil.example" normalizes to
 * "//evil.example", which a browser follows to another site.
 */
export function withParam(url: string, k: string, v: string) {
  const u = new URL(url, "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("err");
  u.searchParams.set(k, v);
  return u.pathname.replace(/^[/\\]+/, "/") + u.search + u.hash;
}

/** The same, without adding a parameter. */
export function localPath(url: string) {
  const u = new URL(url, "http://x");
  return u.pathname.replace(/^[/\\]+/, "/") + u.search + u.hash;
}
