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

/**
 * Fetch a signed PKI object, a CRL or an OCSP response, which publishers serve over plain http by design (RFC 5280 and
 * 6960): the caller verifies its signature before using it. The same rules as outboundFetch otherwise: connected mode,
 * hosts on the allow list, no redirects. Responses over `maxBytes` are refused.
 */
export async function pkiFetch(url: string, init: RequestInit = {}, timeoutMs = 60_000, maxBytes = 100 * 1024 * 1024) {
  if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: outbound network access is disabled. Import files manually instead.");
  const u = new URL(url);
  const allowed = (getSetting("allowed_hosts") ?? "raw.githubusercontent.com").split(/[\s,]+/).filter(Boolean);
  if (!["http:", "https:"].includes(u.protocol) || !allowed.includes(u.hostname)) throw new Error(`Outbound host ${u.hostname} is not on the allow list.`);
  const r = await fetch(u, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
  if (!r.ok) throw new Error(`${u.hostname} returned HTTP ${r.status}`);
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error(`${u.hostname} sent ${len} bytes, more than the ${maxBytes} allowed.`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`${u.hostname} sent more than the ${maxBytes} bytes allowed.`);
  return buf;
}

export const NIST_OSCAL_BASE = "https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/";
