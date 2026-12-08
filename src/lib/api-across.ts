import "server-only";
import type { User } from "./auth";
import { audit } from "./auth";
import { authenticate, json } from "./api";
import { moduleGate } from "./modules";
import type { ModuleId } from "./modules-core";
import { systemIdsUnder } from "./orgs";

type Row<S> = { s: { id: number; name: string; acronym: string | null }; sum: S };

/**
 * The GET handler of a read API endpoint for an org-wide module page: every live system the token's user can see, each
 * with the summary the page shows, filtered as the page filters (?show=, attention by default) and narrowed to an
 * organization unit (?unit=). The module must be on and the token needs the read scope.
 */
export function acrossApi<S, F extends string>(o: {
  module: ModuleId; what: string;
  across: (u: User) => Row<S>[]; filters: readonly (readonly [F, string])[]; filterOf: (v: string | null) => F; matches: (s: S, f: F) => boolean;
}) {
  return async function GET(req: Request) {
    const off = moduleGate(o.module);
    if (off) return off;
    const c = authenticate(req, "read");
    if (c instanceof Response) return c;
    const q = new URL(req.url).searchParams;
    const show = o.filterOf(q.get("show")), unit = Number(q.get("unit")) || null, under = unit ? systemIdsUnder(unit) : null;
    const rows = o.across(c.user).filter((x) => (!under || under.has(x.s.id)) && o.matches(x.sum, show));
    audit(c.user, `API: read ${o.what} across systems`, { details: { via: c.via, show, unit, rows: rows.length } });
    return json({
      show, unit, filters: o.filters.map(([key, label]) => ({ key, label })),
      systems: rows.map(({ s, sum }) => ({ system: { id: s.id, name: s.name, acronym: s.acronym }, summary: sum })),
    });
  };
}
