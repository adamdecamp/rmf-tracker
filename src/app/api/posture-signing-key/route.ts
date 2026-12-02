import fs from "node:fs";
import { currentUser } from "@/lib/auth";
import { signingKeyInfo } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** The public half of this installation's posture report signing key, for the organization above to trust (signed-in users). */
export async function GET() {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const f = process.env.RMF_POSTURE_SIGNING_KEY?.trim();
  if (!f) return new Response("Posture reports aren't signed here.", { status: 404 });
  try {
    const i = signingKeyInfo(fs.readFileSync(f, "utf8"));
    return new Response(i.public_key, { headers: { "Content-Type": "application/x-pem-file", "Content-Disposition": `attachment; filename="posture-signing-key-${i.fingerprint.slice(0, 16)}.pem"`, "Cache-Control": "private, no-store" } });
  } catch (e) { return new Response(e instanceof Error ? e.message : "The signing key can't be read.", { status: 500 }); }
}
