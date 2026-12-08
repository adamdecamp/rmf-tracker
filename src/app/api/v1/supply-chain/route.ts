import { acrossApi } from "@/lib/api-across";
import { scrmAcross, SCRM_FILTERS, scrmFilterOf, scrmMatches } from "@/lib/scrm";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its supply chain summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "supply", what: "supply chain", across: (u) => scrmAcross(u), filters: SCRM_FILTERS, filterOf: scrmFilterOf, matches: scrmMatches });
