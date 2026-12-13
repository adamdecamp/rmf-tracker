import { redirect } from "next/navigation";
import { currentUser, audit } from "@/lib/auth";
import { calendarFile, parseKinds, siteAddress } from "@/lib/calendar";

export const dynamic = "force-dynamic";

/**
 * The signed-in person's calendar of due dates as an .ics file, to import into a calendar once. ?kinds= narrows it.
 * The form on My work sends it, so a problem with the kinds goes back there as a message.
 */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const k = parseKinds(new URL(req.url).searchParams.getAll("kinds"));
  if (k.problem) redirect(`/my-work?err=${encodeURIComponent(k.problem)}#calendar`);
  const f = calendarFile(u, k.kinds, { baseUrl: siteAddress(req) });
  audit(u, "Downloaded the calendar of due dates", { details: { events: f.events, kinds: k.kinds ? [...k.kinds] : "all" } });
  return new Response(f.body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="ramp_due_dates_${new Date().toISOString().slice(0, 10)}.ics"`, "Cache-Control": "private, no-store" },
  });
}
