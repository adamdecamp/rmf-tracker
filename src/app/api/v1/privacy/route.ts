import { acrossApi } from "@/lib/api-across";
import { privacyAcross, PRIVACY_FILTERS, privacyFilterOf, privacyMatches } from "@/lib/privacy";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its privacy summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "privacy", what: "privacy", across: (u) => privacyAcross(u), filters: PRIVACY_FILTERS, filterOf: privacyFilterOf, matches: privacyMatches });
