import { acrossApi } from "@/lib/api-across";
import { ppsmAcross, PPSM_FILTERS, ppsmFilterOf, ppsmMatches } from "@/lib/ppsm";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its PPSM summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "ppsm", what: "PPSM", across: (u) => ppsmAcross(u), filters: PPSM_FILTERS, filterOf: ppsmFilterOf, matches: ppsmMatches });
