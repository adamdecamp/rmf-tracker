import { acrossApi } from "@/lib/api-across";
import { cryptoAcross, CRYPTO_FILTERS, cryptoFilterOf, cryptoMatches } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its cryptography summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "crypto", what: "cryptography", across: (u) => cryptoAcross(u), filters: CRYPTO_FILTERS, filterOf: cryptoFilterOf, matches: cryptoMatches });
