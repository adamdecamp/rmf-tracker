// Two people editing the same record: refuse the second save instead of silently overwriting the first. Pure.

/**
 * `seen` is the record's updated_at when the form was opened (sent back in a hidden field); `current` is its value
 * now. A form that sends nothing (a new record, or an older page) is not checked.
 */
export function staleProblem(seen: string, current: string | null | undefined, what: string): string | null {
  if (!seen || !current || seen === current) return null;
  return `${what} was changed by someone else after you opened it (at ${current.slice(0, 16).replace("T", " ")} UTC). Nothing was saved: reload the page to see the change, then make yours again.`;
}
