// What a user sees when something fails (SI-11). Pure.
//
// Messages the app writes on purpose (a plain Error thrown by our own checks) are shown as they are. Database
// constraint failures get a plain explanation instead of the table and column names. Anything else (a code bug, an
// unexpected database error) is shown only as a generic message with a short reference; the detail goes to the
// server log and the audit log, where administrators can find it by that reference.

export type ShownError = { text: string; internal: boolean; detail: string };

const isSqlite = (e: Error & { code?: unknown; errcode?: unknown }) => e.code === "ERR_SQLITE_ERROR" || typeof e.errcode === "number" || /^SQLITE_|constraint failed|no such (table|column)|database is locked/i.test(e.message);

/** A short reference to quote to an administrator, such as "E-7F3A2C". */
export const errorRef = (rand: () => number = Math.random) => `E-${Math.floor(rand() * 0xffffff).toString(16).toUpperCase().padStart(6, "0")}`;

export function shownError(e: unknown, ref: string): ShownError {
  const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  if (!(e instanceof Error)) return { text: generic(ref), internal: true, detail };
  if (isSqlite(e)) {
    const m = e.message;
    if (/UNIQUE constraint failed/i.test(m)) return { text: "That already exists, so it wasn't saved again.", internal: false, detail };
    if (/FOREIGN KEY constraint failed/i.test(m)) return { text: "That record is linked to other records, so it can't be changed or removed that way.", internal: false, detail };
    if (/(NOT NULL|CHECK) constraint failed/i.test(m)) return { text: "A required value is missing or out of range, so nothing was saved.", internal: false, detail };
    if (/database is (locked|busy)|SQLITE_BUSY/i.test(m)) return { text: "The database is busy. Try again in a moment.", internal: false, detail };
    return { text: generic(ref), internal: true, detail };
  }
  // A JavaScript error is a bug, not a message for the user.
  if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError || e.name !== "Error") return { text: generic(ref), internal: true, detail };
  return { text: e.message || generic(ref), internal: !e.message, detail };
}

const generic = (ref: string) => `Something went wrong, and the change may not have been saved. Check the page, and if it happens again give your administrator reference ${ref}.`;
