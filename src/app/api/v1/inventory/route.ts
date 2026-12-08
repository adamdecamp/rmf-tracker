import { acrossApi } from "@/lib/api-across";
import { inventoryAcross, INVENTORY_FILTERS, inventoryFilterOf, inventoryMatches } from "@/lib/inventory";

export const dynamic = "force-dynamic";

/** Every live system the token's user can see, with its inventory summary, filtered like the page (?show=, attention by default; ?unit=). */
export const GET = acrossApi({ module: "inventory", what: "inventory", across: (u) => inventoryAcross(u), filters: INVENTORY_FILTERS, filterOf: inventoryFilterOf, matches: inventoryMatches });
