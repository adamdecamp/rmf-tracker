import { acrossApi } from "@/lib/api-across";
import { stigAcross, STIG_FILTERS, stigFilterOf, stigMatches } from "@/lib/stig";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its STIG checklists summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "stigs", what: "STIG checklists", across: (u) => stigAcross(u), filters: STIG_FILTERS, filterOf: stigFilterOf, matches: stigMatches });
