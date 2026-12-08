import { acrossApi } from "@/lib/api-across";
import { contingencyAcross, CP_FILTERS, cpFilterOf, cpMatches } from "@/lib/contingency";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its contingency plans summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "contingency", what: "contingency plans", across: (u) => contingencyAcross(u), filters: CP_FILTERS, filterOf: cpFilterOf, matches: cpMatches });
