import { audit } from "@/lib/auth";
import { authenticateFeed, json } from "@/lib/api";
import { calendarFile, parseKinds, expiryNotices, siteAddress } from "@/lib/calendar";

export const dynamic = "force-dynamic";

/**
 * The token owner's calendar of due dates as an iCalendar feed, for a calendar program to subscribe to. A calendar
 * token may come in the address (?token=); ?kinds= narrows the feed. A calendar token's feed also carries two notices
 * of the day the link stops working.
 */
export async function GET(req: Request) {
  const c = authenticateFeed(req);
  if (c instanceof Response) return c;
  const k = parseKinds(new URL(req.url).searchParams.getAll("kinds"));
  if (k.problem) return json({ error: k.problem }, 400);
  const f = calendarFile(c.user, k.kinds, { baseUrl: siteAddress(req), extra: c.calendarOnly ? expiryNotices(c.tokenId, c.expires) : [] });
  // A calendar program fetches its link every few hours: one entry for a calendar token's first use of the day. Any other token is a script's, audited each time as elsewhere.
  if (c.firstToday || !c.calendarOnly) audit(c.user, "API: read the calendar feed", { details: { via: c.via, events: f.events, kinds: k.kinds ? [...k.kinds] : "all" } });
  return new Response(f.body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="ramp-due-dates.ics"', "Cache-Control": "private, no-store" } });
}
