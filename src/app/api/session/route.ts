import { sessionStatus, destroySession, audit } from "@/lib/auth";
import { endMessage, WARN_MS } from "@/lib/session-core";

export const dynamic = "force-dynamic";

async function reply(touch: boolean) {
  const { user, state, policy } = await sessionStatus(touch);
  const headers = { "Cache-Control": "no-store" };
  if (!user || !state?.ok) {
    const message = state && !state.ok ? endMessage(state.reason, policy) : "You are signed out. Sign in again to continue.";
    return Response.json({ ok: false, reason: state && !state.ok ? state.reason : "signed-out", message }, { status: 401, headers });
  }
  return Response.json({ ok: true, idleLeftMs: state.idleLeftMs, absoluteLeftMs: state.absoluteLeftMs, warnMs: WARN_MS, idleMinutes: policy.idleMinutes, maxHours: policy.maxHours }, { headers });
}

/** Time left in this session. Does not count as activity. */
export async function GET() {
  return reply(false);
}

/** Lock now at the user's request (AC-11 a): the session ends and the user must sign in again. Same origin only. */
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return Response.json({ ok: false, message: "Cross-origin request refused." }, { status: 403 });
  const { user } = await sessionStatus(false);
  await destroySession();
  if (user) audit(user, "Session locked by user");
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

/** Record user activity seen by the browser (typing, clicking, scrolling) and return the time left. Same origin only. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ ok: false, message: "Cross-origin request refused." }, { status: 403 });
  return reply(true);
}

function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("host");
  return origin === new URL(req.url).origin || (!!host && (origin === `https://${host}` || origin === `http://${host}`));
}
