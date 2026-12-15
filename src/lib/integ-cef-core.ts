// CEF and LEEF event logs exported from a syslog server or SIEM, as alerts in the integration layer. Pure.
//
// CEF (Micro Focus / OpenText ArcSight Common Event Format): "CEF:Version|Device Vendor|Device Product|Device
// Version|Signature ID|Name|Severity|Extension", with "\|" and "\\" escaped in the header and "\=", "\\", "\n" and
// "\r" in the extension. LEEF (IBM QRadar Log Event Extended Format): "LEEF:1.0|Vendor|Product|Version|EventID|"
// then tab-separated key=value attributes; LEEF 2.0 adds a delimiter field (a character or its hex code, such as x5E).
// Anything before "CEF:" or "LEEF:" on a line (a syslog header) is ignored. Each vendor and product becomes its own
// source, so copies of the same event forwarded through different paths stay attributed to the device that raised it.

import { emptyObs, emptyAsset, normHost, type Batch, type Obs, type AssetObs, type IdentityObs, type Severity } from "./integ-core.ts";

/** An account named in an event ("DOMAIN\user", "user@domain" or "user") as an identity, or null. */
export function identityOf(v: string | undefined): IdentityObs | null {
  const s = (v ?? "").trim();
  if (!s || s === "-" || s.length > 200) return null;
  const bs = s.indexOf("\\");
  if (bs > 0) { const domain = s.slice(0, bs), account = s.slice(bs + 1); return account ? { ref: `u:${s.toLowerCase()}`, account, domain, upn: null } : null; }
  const at = s.lastIndexOf("@");
  if (at > 0) return { ref: `u:${s.toLowerCase()}`, account: s.slice(0, at), domain: s.slice(at + 1), upn: s };
  return { ref: `u:${s.toLowerCase()}`, account: s, domain: null, upn: null };
}

export type CefEvent = { format: "CEF" | "LEEF"; version: string; vendor: string; product: string; deviceVersion: string; signature: string; name: string; severity: string; ext: Record<string, string> };

/** Split on a separator that a backslash can escape, then unescape. */
function splitEscaped(s: string, sep: string, max: number): string[] {
  const out: string[] = []; let cur = "";
  for (let i = 0; i < s.length; i++) {
    // The last field (a CEF extension, LEEF attributes) keeps its own escapes for its own parser.
    if (out.length === max - 1) { cur += s.slice(i); break; }
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) { cur += s[i + 1]; i++; continue; }
    if (c === sep && out.length < max - 1) { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

/** CEF extension: key=value pairs where a value runs until the next " key=". */
export function cefExtension(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(?:^|\s)([A-Za-z0-9_.\-[\]]+)=/g;
  const marks: { key: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    // An escaped "\=" is part of a value, not a new key.
    if (m.index + m[0].length - 2 >= 0 && s[m.index + m[0].length - 2] === "\\") continue;
    marks.push({ key: m[1] ?? "", start: m.index + (m[0].startsWith(" ") || m[0].startsWith("\t") ? 1 : 0), end: m.index + m[0].length });
  }
  marks.forEach((k, i) => {
    const raw = s.slice(k.end, marks[i + 1]?.start ?? s.length).replace(/\s+$/, "");
    // One pass: an escaped backslash before "n" (C:\\\\notepad.exe) is a backslash and the letter n, not a line break.
    out[k.key] = raw.replace(/\\([\\=nr])/g, (_, c: string) => (c === "n" ? "\n" : c === "r" ? "\r" : c));
  });
  return out;
}

export function parseLine(line: string): CefEvent | null {
  const ci = line.indexOf("CEF:"), li = line.indexOf("LEEF:");
  if (ci >= 0 && (li < 0 || ci < li)) {
    const f = splitEscaped(line.slice(ci + 4), "|", 8);
    if (f.length < 8) return null;
    const [version = "", vendor = "", product = "", deviceVersion = "", signature = "", name = "", severity = "", ext = ""] = f;
    return { format: "CEF", version: version.trim(), vendor: vendor.trim(), product: product.trim(), deviceVersion: deviceVersion.trim(), signature: signature.trim(), name: name.trim(), severity: severity.trim(), ext: cefExtension(ext) };
  }
  if (li >= 0) {
    const body = line.slice(li + 5), version = (body.split("|", 1)[0] ?? "").trim();
    const head = splitEscaped(body, "|", version.startsWith("2") ? 7 : 6);
    if (head.length < (version.startsWith("2") ? 7 : 6)) return null;
    const [, vendor = "", product = "", deviceVersion = "", signature = "", h5 = "", h6 = ""] = head;
    let delim = "\t", attrs = h5;
    if (version.startsWith("2")) {
      const d = h5.trim();
      delim = /^x[0-9a-f]{2}$/i.test(d) ? String.fromCharCode(parseInt(d.slice(1), 16)) : d || "\t";
      attrs = h6;
    }
    const ext: Record<string, string> = {};
    for (const pair of attrs.split(delim)) { const eq = pair.indexOf("="); if (eq > 0) ext[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim(); }
    return { format: "LEEF", version, vendor: vendor.trim(), product: product.trim(), deviceVersion: deviceVersion.trim(), signature: signature.trim(), name: ext.name ?? ext.cat ?? signature.trim(), severity: ext.sev ?? "", ext };
  }
  return null;
}

/** CEF severity 0 to 10 (or Low, Medium, High, Very-High in CEF 1) and LEEF sev 1 to 10, on the app's scale. */
export function sevFromCef(v: string): Severity | null {
  const s = v.trim().toLowerCase();
  if (s === "low") return "low"; if (s === "medium") return "medium"; if (s === "high") return "high"; if (s === "very-high" || s === "very high") return "critical";
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n < 0 || n > 10) return null;
  return n <= 3 ? "low" : n <= 6 ? "medium" : n <= 8 ? "high" : "critical";
}

/** Extension keys read into the normalized record; anything else is kept in the raw record and reported. */
export const CEF_READ = new Set(["src", "sourceAddress", "srcIP", "dst", "destinationAddress", "dstIP", "dhost", "destinationHostName", "identHostName", "shost", "sourceHostName", "dvchost", "dvc",
  "rt", "end", "start", "devTime", "deviceReceiptTime", "msg", "cat", "spt", "dpt", "dstPort", "proto", "act", "suser", "duser", "usrName", "name", "sev"]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const privateIp = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(ip) || /^(fc|fd|fe80)/i.test(ip);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "unknown";

/** An event time: milliseconds since 1970 (CEF rt), seconds, or a date string. */
function eventTime(v: string | undefined): string | null {
  if (!v) return null;
  if (/^\d{12,14}$/.test(v)) return new Date(Number(v)).toISOString();
  if (/^\d{9,11}$/.test(v)) return new Date(Number(v) * 1000).toISOString();
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/**
 * Parse a log file of CEF and LEEF lines into one batch per vendor and product. Repeats of the same signature
 * between the same addresses are one alert with an occurrence count and first and last times.
 */
export function fromCefLeef(text: string, label: string): { product: string; batch: Batch }[] {
  type G = { o: Obs; n: number };
  const by = new Map<string, { vendor: string; product: string; groups: Map<string, G>; assets: Map<string, AssetObs>; ids: Map<string, IdentityObs>; unread: Set<string> }>();
  let lines = 0, events = 0, bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    lines++;
    const e = parseLine(line);
    if (!e) { if (/CEF:|LEEF:/.test(line)) bad++; continue; }
    events++;
    const key = `${slug(e.vendor)}_${slug(e.product)}`;
    const src = by.get(key) ?? { vendor: e.vendor, product: e.product, groups: new Map(), assets: new Map(), ids: new Map(), unread: new Set<string>() };
    by.set(key, src);
    const x = e.ext;
    const extra = Object.entries(x).filter(([k]) => !CEF_READ.has(k));
    for (const [k] of extra) src.unread.add(k);
    const srcIp = x.src ?? x.sourceAddress ?? x.srcIP ?? "", dstIp = x.dst ?? x.destinationAddress ?? x.dstIP ?? "";
    const dhost = normHost(x.dhost ?? x.destinationHostName ?? x.identHostName ?? null), shost = normHost(x.shost ?? x.sourceHostName ?? null);
    // The affected asset: the internal end when only one end is internal; otherwise the destination.
    const useDst = !!dstIp && (privateIp(dstIp) || !privateIp(srcIp || "0.0.0.0"));
    const ip = useDst ? dstIp : srcIp, host = useDst ? dhost : shost;
    const ref = host || ip || normHost(x.dvchost ?? null) || x.dvc || null;
    if (ref && !src.assets.has(ref)) src.assets.set(ref, emptyAsset({ ref, hostname: host && !IPV4.test(host) ? host : null, ip: ip && IPV4.test(ip) ? ip : null }));
    const ident = identityOf(x.suser ?? x.duser ?? x.usrName);
    if (ident && !src.ids.has(ident.ref)) src.ids.set(ident.ref, ident);
    const t = eventTime(x.rt ?? x.end ?? x.start ?? x.devTime ?? x.deviceReceiptTime);
    // Events for different accounts stay apart (a failed sign-in for one user is not one for another).
    const gk = `${e.signature}|${srcIp}|${dstIp}|${ref ?? ""}${ident ? `|${ident.ref}` : ""}`;
    const g = src.groups.get(gk);
    if (g) { g.n++; if (t && (!g.o.lastSeen || t > g.o.lastSeen)) g.o.lastSeen = t; if (t && (!g.o.firstSeen || t < g.o.firstSeen)) g.o.firstSeen = t; continue; }
    src.groups.set(gk, { n: 1, o: emptyObs({
      type: "alert", assetRef: ref, identityRef: ident?.ref ?? null, sourceId: gk, title: (e.name || `${e.format} event ${e.signature}`).slice(0, 300),
      description: [x.msg, x.cat ? `Category: ${x.cat}` : "", srcIp || dstIp ? `${srcIp || "?"}${x.spt ? `:${x.spt}` : ""} → ${dstIp || "?"}${x.dpt ? `:${x.dpt}` : ""}` : ""].filter(Boolean).join(" ").slice(0, 2000),
      severityOrig: e.severity ? `${e.format} ${e.severity}` : null, severity: sevFromCef(e.severity),
      port: Number(x.dpt ?? x.dstPort) || null, protocol: (x.proto ?? "").toLowerCase() || null,
      detectedAt: t, firstSeen: t, lastSeen: t, observedAt: t, statusOrig: x.act ?? null, open: null,
      // A syslog line names its device but not always the affected host for certain.
      confidence: ref ? (host ? "high" : "medium") : "low", reviewNeeded: !ref,
      raw: { format: `${e.format}:${e.version}`, vendor: e.vendor, product: e.product, deviceVersion: e.deviceVersion, signature: e.signature, src: srcIp || null, dst: dstIp || null, device: x.dvchost ?? x.dvc ?? null, action: x.act ?? null, user: x.suser ?? x.duser ?? x.usrName ?? null,
        ...(extra.length ? { extra: Object.fromEntries(extra.slice(0, 40).map(([k, v]) => [k, v.slice(0, 500)])) } : {}) },
    }) });
  }
  if (!lines) throw new Error("The file is empty.");
  if (!events) throw new Error(bad ? `${bad} line(s) start like CEF or LEEF but could not be read (a CEF header has 7 fields separated by "|"; LEEF 1.0 has 5, LEEF 2.0 has 6).` : "No line in the file is a CEF or LEEF event.");
  const warn = [lines - events - bad > 0 ? `${lines - events - bad} line(s) were not CEF or LEEF and were skipped.` : "", bad ? `${bad} CEF or LEEF line(s) could not be read.` : ""].filter(Boolean);
  return [...by.entries()].map(([product, s]) => ({
    product,
    batch: { assets: [...s.assets.values()], identities: [...s.ids.values()], obs: [...s.groups.values()].map(({ o, n }) => ({ ...o, raw: { ...o.raw, occurrences: n } })), coverage: [],
      warnings: [...warn, ...(s.unread.size ? [`Fields not normalized (kept in each alert's raw record, from its first event): ${[...s.unread].slice(0, 15).join(", ")}${s.unread.size > 15 ? ", …" : ""}.`] : [])], sourceLabel: `${label} (${s.vendor} ${s.product})` },
  }));
}
