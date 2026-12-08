import { acrossApi } from "@/lib/api-across";
import { scanAcross, SCAN_FILTERS, scanFilterOf, scanMatches } from "@/lib/scan";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its vulnerability scans summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "scans", what: "vulnerability scans", across: (u) => scanAcross(u), filters: SCAN_FILTERS, filterOf: scanFilterOf, matches: scanMatches });
