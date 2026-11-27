import "server-only";
import { all } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { systemStats, systemControls, overallImpact, type System } from "./systems";
import { ztReadiness } from "./zt";
import { raptorEvidence } from "./raptor";
import { daysUntil } from "./rmf";

export function visibleSystems(u: User): System[] {
  const ids = visibleSystemIds(u);
  const rows = all<System>("SELECT * FROM systems ORDER BY disposed_at IS NOT NULL, name");
  return ids === "all" ? rows : rows.filter((s) => ids.includes(s.id));
}

export function portfolio(u: User) {
  return visibleSystems(u).map((s) => {
    const st = systemStats(s.id);
    const zt = st.total ? ztReadiness(systemControls(s.id)) : null;
    const rap = raptorEvidence(s.id);
    const active = rap.evals.filter((e) => !e.user.disabled);
    return {
      s, st, impact: overallImpact(s), atoDays: daysUntil(s.ato_expiration),
      ztTarget: zt?.levels["Target"]?.ready ?? null,
      raptorPct: active.length ? Math.round((active.filter((e) => e.compliant).length / active.length) * 100) : null,
      raptorAge: rap.oldest ? Math.floor((Date.now() - Date.parse(rap.oldest)) / 86400000) : null,
    };
  });
}
