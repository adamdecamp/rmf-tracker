import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { visibleConnectors } from "@/lib/integ";
import { apiConnector } from "@/lib/integ-api";

export const dynamic = "force-dynamic";

/** Connectors the token owner can see, with health and last error (settings are not returned). */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  return json({ connectors: visibleConnectors(c.user).filter((x) => x.impl !== "analyst").map(apiConnector) });
}
