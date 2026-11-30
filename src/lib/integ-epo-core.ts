// Trellix (McAfee) ePolicy Orchestrator - On-prem managed systems, from the Web API's core.executeQuery. Pure. Built from
// the ePO - On-prem Web API Scripting Reference Guide (docs.trellix.com): https://<server>:<port>/remote/<command> (8443
// by default) with HTTP Basic, :output=json, role-based permissions as in the console, ad-hoc queries (target, select,
// where, S-expressions such as newerThan with milliseconds), and the Managed Systems target EPOLeafNode (NodeName,
// LastUpdate shown as "Last Communication", os, ManagedState, AgentVersion, AgentGUID, Tags) with the related
// EPOComputerProperties (ComputerName, DomainName, Description). The guide shows verbose and terse output beginning
// "OK:" but no JSON example, so rows are read by column name or by the console's labels. Not run against a live server.

import { emptyObs, emptyAsset, normHost, type Batch, type Obs, type AssetObs } from "./integ-core.ts";

export const EPO_SELECT = ["EPOLeafNode.NodeName", "EPOLeafNode.LastUpdate", "EPOLeafNode.os", "EPOLeafNode.ManagedState", "EPOLeafNode.AgentVersion", "EPOLeafNode.AgentGUID", "EPOLeafNode.Tags",
  "EPOComputerProperties.ComputerName", "EPOComputerProperties.DomainName", "EPOComputerProperties.Description"];

const s = (v: unknown) => (v == null || v === "" || v === "null" ? null : String(v).trim() || null);

/** The rows of a core.executeQuery JSON response, after the "OK:" status line; an "Error" status is raised. */
export function epoRows(text: string): Record<string, unknown>[] {
  const t = text.replace(/^﻿/, "").trimStart();
  if (/^Error\b/i.test(t)) throw new Error(`ePO: ${t.split(/\r?\n/).slice(0, 3).join(" ").slice(0, 300)}`);
  const body = t.replace(/^OK:\s*/, "");
  let d: unknown;
  try { d = JSON.parse(body); } catch { throw new Error("Expecting ePO Web API JSON output (core.executeQuery with :output=json)."); }
  if (!Array.isArray(d)) throw new Error("Expecting a list of rows from core.executeQuery.");
  return d.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r));
}

/** A value by its column name, else by the label the console shows for it. */
const col = (r: Record<string, unknown>, name: string, ...labels: string[]) => { for (const k of [name, ...labels]) if (k in r) return r[k]; return undefined; };
const when = (v: unknown) => { if (typeof v === "number" && v > 0) return new Date(v).toISOString(); const x = s(v); if (!x) return null; const t = Date.parse(x); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/**
 * Managed systems as assets (system name, agent GUID, OS), and RAMP's agent check: a managed system whose agent last
 * communicated more than `days` ago, or never, is an open finding. Systems ePO lists as unmanaged are inventoried only.
 */
export function fromEpoSystems(rows: Record<string, unknown>[], label: string, opts: { days: number; now?: Date }): Batch {
  const now = opts.now ?? new Date(), cut = new Date(now.getTime() - opts.days * 86400000).toISOString();
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, unmanaged = 0, never = 0, stale = 0;
  for (const r of rows) {
    const name = s(col(r, "EPOLeafNode.NodeName", "System Name")) ?? s(col(r, "EPOComputerProperties.ComputerName", "Computer Name"));
    if (!name) { skipped++; continue; }
    const guid = s(col(r, "EPOLeafNode.AgentGUID", "Agent GUID")), host = normHost(name);
    const ref = guid ? `epo:${guid.toLowerCase()}` : `epo:${host}`;
    assets.push(emptyAsset({ ref, hostname: host, agentId: guid, os: s(col(r, "EPOLeafNode.os", "OS")) }));
    const state = s(col(r, "EPOLeafNode.ManagedState", "Managed State"));
    if (state && /^(0|false|unmanaged)$/i.test(state)) { unmanaged++; continue; }
    const last = when(col(r, "EPOLeafNode.LastUpdate", "Last Communication"));
    const open = !last || last < cut;
    if (!last) never++; else if (open) stale++;
    obs.push(emptyObs({
      type: "configuration", assetRef: ref, sourceId: `${ref}|agent-communication`, title: `ePO agent not communicating: ${name}`,
      description: [last ? `Last communication ${last.slice(0, 16).replace("T", " ")} UTC.` : "No communication recorded.", s(col(r, "EPOLeafNode.AgentVersion", "Agent Version", "Agent Version (deprecated)")) ? `Agent ${col(r, "EPOLeafNode.AgentVersion", "Agent Version", "Agent Version (deprecated)")}.` : "",
        s(col(r, "EPOLeafNode.Tags", "Tags")) ? `Tags: ${col(r, "EPOLeafNode.Tags", "Tags")}.` : "", `RAMP's check: the agent of a managed system communicates at least every ${opts.days} days.`].filter(Boolean).join(" "),
      severityOrig: null, severity: open ? "medium" : "info", statusOrig: last ? (open ? `no communication for over ${opts.days} days` : "communicating") : "never communicated", open,
      detectedAt: now.toISOString(), observedAt: now.toISOString(), lastSeen: last, confidence: last ? "high" : "medium",
      raw: { node: name, computer: s(col(r, "EPOComputerProperties.ComputerName", "Computer Name")), domain: s(col(r, "EPOComputerProperties.DomainName", "Domain Name")), description: s(col(r, "EPOComputerProperties.Description", "Description")),
        agent_guid: guid, agent_version: s(col(r, "EPOLeafNode.AgentVersion", "Agent Version", "Agent Version (deprecated)")), managed_state: state, last_communication: last, tags: s(col(r, "EPOLeafNode.Tags", "Tags")) },
    }));
  }
  if (skipped) warn.push(`${skipped} row(s) without a system name were skipped.`);
  if (unmanaged) warn.push(`${unmanaged} unmanaged system(s) inventoried without the agent check.`);
  if (stale) warn.push(`${stale} managed system(s) whose agent hasn't communicated in ${opts.days} days.`);
  if (never) warn.push(`${never} managed system(s) with no communication recorded.`);
  if (obs.length) warn.push("Severity is RAMP's reading: medium for a managed system whose agent isn't communicating (its protection and reporting can't be confirmed).");
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
