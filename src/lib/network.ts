import "server-only";
import { getSetting } from "./db";

export type NetworkMode = "connected" | "airgapped";

export function networkMode(): NetworkMode {
  return getSetting("network_mode") === "connected" ? "connected" : "airgapped";
}

/** The only way the server reaches the internet. Refuses in air-gapped mode. */
export async function outboundFetch(url: string, init?: RequestInit) {
  if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: outbound network access is disabled. Import files manually instead.");
  const u = new URL(url);
  const allowed = (getSetting("allowed_hosts") ?? "raw.githubusercontent.com").split(/[\s,]+/).filter(Boolean);
  if (u.protocol !== "https:" || !allowed.includes(u.hostname)) throw new Error(`Outbound host ${u.hostname} is not on the allow list.`);
  const ctl = AbortSignal.timeout(60_000);
  const r = await fetch(u, { ...init, signal: ctl, redirect: "error" });
  if (!r.ok) throw new Error(`${u.hostname} returned HTTP ${r.status}`);
  return r;
}

export const NIST_OSCAL_BASE = "https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/";
