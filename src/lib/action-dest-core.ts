// Where a form action sends the browser afterwards. Pure.

/**
 * An action returns either a path to go to or a message to show. Paths have no white space, so a message that starts
 * with a name the user typed ("/data added.") is shown as a message, not followed as a link.
 */
export const isLocalPath = (r: string) => /^\/\S*$/.test(r);

/** The path, query and hash only, so "//host/x" or "/\\host" can't send the browser to another site. */
export const sameSite = (r: string) => { const u = new URL(r, "http://x"); return u.pathname + u.search + u.hash; };
