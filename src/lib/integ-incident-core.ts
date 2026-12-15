// Escalating security tool alerts into incident records (IR-4, IR-5, IR-6). Pure, so it is unit-tested directly.

/** Finding types that go to incident handling rather than the POA&M. */
import { isOneOf } from "./guards-core.ts";

export const INCIDENT_TYPES = ["alert", "incident"] as const;

export type AlertForIncident = {
  id: number; type: string; title: string; severity: string | null; status: string; asset: string | null; asset_ip: string | null; identity: string | null;
  sources: string[]; first_seen: string; last_seen: string | null; description: string; marking: string | null;
};

/** Why an alert can't be escalated, or null. */
export function escalateBlocker(a: Pick<AlertForIncident, "type" | "status">, systemId: number | null): string | null {
  if (!isOneOf(INCIDENT_TYPES, a.type)) return "Only alerts and incidents from security tools are escalated; vulnerabilities and configuration findings go to the POA&M.";
  if (!systemId) return "The alert's asset is not assigned to a system.";
  if (a.status === "False positive") return "It is marked a false positive.";
  return null;
}

/** ISO time of the earliest alert, used as the detection time (when the organization's tools first saw it). */
export function earliest(alerts: Pick<AlertForIncident, "first_seen">[]) {
  const ts = alerts.map((a) => Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(a.first_seen) ? a.first_seen : `${a.first_seen.replace(" ", "T")}Z`)).filter(Number.isFinite);
  return ts.length ? new Date(Math.min(...ts)).toISOString() : null;
}

/** Prefilled incident fields: a title, the affected hosts and accounts, and a description listing each alert as evidence. */
export function incidentDraft(alerts: AlertForIncident[]) {
  const hosts = [...new Set(alerts.flatMap((a) => [a.asset && `${a.asset}${a.asset_ip && a.asset_ip !== a.asset ? ` (${a.asset_ip})` : ""}`]).filter((x): x is string => !!x))];
  const ids = [...new Set(alerts.map((a) => a.identity).filter((x): x is string => !!x))];
  const first = alerts[0];
  if (!first) throw new Error("An incident draft needs at least one alert.");
  const title = (alerts.length === 1 ? first.title : `${first.title} and ${alerts.length - 1} related alert${alerts.length > 2 ? "s" : ""}`).slice(0, 200);
  const lines = alerts.map((a) => `- Integration finding #${a.id} (${a.sources.join(", ") || "unknown source"}): ${a.title}; severity ${a.severity ?? "unknown"}; ${a.asset ?? "no asset"}; first ${a.first_seen.slice(0, 16).replace("T", " ")} UTC${a.last_seen ? `, last ${a.last_seen.slice(0, 16).replace("T", " ")} UTC` : ""}${a.description ? `. ${a.description.slice(0, 300)}` : ""}`);
  const markings = [...new Set(alerts.map((a) => a.marking).filter(Boolean))];
  return {
    title,
    affected: [...hosts.map((h) => `Host: ${h}`), ...ids.map((i) => `Account: ${i}`)].join("\n").slice(0, 4000),
    description: [`Escalated from ${alerts.length} security tool alert${alerts.length === 1 ? "" : "s"}:`, ...lines, markings.length ? `Handling: ${markings.join(", ")}` : ""].filter(Boolean).join("\n").slice(0, 8000),
    detected_at: earliest(alerts),
  };
}
