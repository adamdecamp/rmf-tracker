import "server-only";
import { all, get } from "./db";
import { registration } from "./registration";
import { systemDirectives } from "./directives";
import { disposalChecklist } from "./disposal-core";
export * from "./disposal-core";

/** What the records say still needs doing before this system is decommissioned (M-7). */
export function disposalPicture(systemId: number) {
  const reg = registration(systemId);
  return disposalChecklist({
    activeConnections: all<{ name: string }>("SELECT name FROM interconnections WHERE system_id = ? AND status <> 'Disconnected' ORDER BY name", systemId).map((r) => r.name),
    sanitizationRecords: get<{ n: number }>("SELECT COUNT(*) AS n FROM media_sanitization WHERE system_id = ?", systemId)?.n ?? 0,
    openPoam: get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND status IN ('Open','Ongoing')", systemId)?.n ?? 0,
    openDirectives: systemDirectives(systemId).filter((x) => x.k.state !== "Done" && x.k.state !== "Closed").length,
    disnApproval: reg.connection_approval === "ATC" || reg.connection_approval === "IATC" ? reg.connection_approval : "",
    cssp: reg.cssp_provider.trim(),
    connectors: all<{ name: string }>("SELECT name FROM integ_connectors WHERE system_id = ? AND enabled = 1 ORDER BY name", systemId).map((r) => r.name),
    inheritors: all<{ name: string }>("SELECT DISTINCT s.name FROM system_controls sc JOIN systems s ON s.id = sc.system_id WHERE sc.inherited_from = ? AND sc.included = 1 AND s.disposed_at IS NULL ORDER BY s.name", systemId).map((r) => r.name),
  });
}
