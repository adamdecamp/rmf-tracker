// Reads A.U.D.I.T. (Automated User Data Integration and Tracking) ".audit-status.json" organization snapshots (format
// version 1, plain or AES-256-GCM encrypted) and judges each user's evidence the way A.U.D.I.T. does, using A.U.D.I.T.'s
// own rule files (src/lib/audit-rules, copied unchanged): the evidence each user needs under the system's requirement
// policy, renewal periods and the Due Soon window, the system's time zone, and evidence dates read from filenames. The
// reader mirrors A.U.D.I.T.'s app/organization-status-package.ts; the per-user status mirrors app/user-status-utils.ts and
// app/application/user-compliance.ts. Pure.

import { decodeRequirementPolicy, defaultRequirementPolicy, dueSoonDaysUnder, kindLabelUnder, requiredKindsUnder, type RequirementPolicy } from "./audit-rules/domain/requirement-policy.ts";
import { evidenceDaysToDue, evidenceStatusAt, requirementDueDate } from "./audit-rules/compliance-rules.ts";
import { dayNumberOfCalendarDate, fallbackTimeZone, isValidTimeZone, localDayNumber } from "./audit-rules/compliance-time-zone.ts";
import { canonicalArtifactKind, disabledSaarFilename, evidenceDateIsInFuture, filenameMatchesKind, parseDate, registerSystemCustomEvidenceTypes } from "./audit-rules/filename-utils.ts";

export const PLAIN_FORMAT = "AUDIT Organization Status";
export const ENCRYPTED_FORMAT = "AUDIT Encrypted Organization Status";
const KDF_ITERATIONS = 600_000;
const MAX_BYTES = 35 * 1024 * 1024;

export type AuditArtifact = { kind: string; filename: string };
export type AuditException = { artifact: string; reason: string; expiresOn: string };
export type AuditUser = { id: string; last: string; first: string; middle: string; email: string; disabled: boolean; roles: string[]; privilegedTypes: string[]; artifacts: AuditArtifact[]; exceptions: AuditException[] };
export type AuditSystem = { id: string; name: string; type: string; requirementPolicy?: RequirementPolicy; timeZone?: string };
export type AuditPayload = { format: string; version: 1; generatedAtUtc: string; applicationVersion: string; ruleSetVersion: string; system: AuditSystem; organization: string; users: AuditUser[] };
export type AuditPackage = { payload: AuditPayload; contentSha256: string; encrypted: boolean };

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\r\n\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");
const textArray = (v: unknown, maxItems: number, maxLen: number) => (Array.isArray(v) ? Array.from(new Set(v.slice(0, maxItems).map((x) => clean(x, maxLen)).filter(Boolean))) : []);
const enc = new TextEncoder();

async function sha256Hex(bytes: Uint8Array) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
function b64(value: string, maxBytes: number) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length > Math.ceil(maxBytes / 3) * 4 + 4) throw new Error("The encrypted snapshot contains invalid binary data.");
  const buf = Buffer.from(value, "base64");
  if (buf.length > maxBytes) throw new Error("The encrypted snapshot exceeds its safety limit.");
  return new Uint8Array(buf);
}

export function requiresPassphrase(text: string) {
  try { return (JSON.parse(text) as { format?: unknown }).format === ENCRYPTED_FORMAT; } catch { return false; }
}

/** The system's evidence requirements and time zone, decoded strictly as A.U.D.I.T. does; damaged settings refuse the snapshot. */
function systemSettings(system: Record<string, unknown>): Pick<AuditSystem, "requirementPolicy" | "timeZone"> {
  const requirementPolicy = system.requirementPolicy === undefined ? undefined : decodeRequirementPolicy(system.requirementPolicy);
  if (system.requirementPolicy !== undefined && !requirementPolicy) throw new Error("The information system's evidence requirements in this snapshot are invalid.");
  if (system.timeZone !== undefined && !isValidTimeZone(system.timeZone)) throw new Error("The information system's time zone in this snapshot is invalid.");
  return { ...(requirementPolicy ? { requirementPolicy } : {}), ...(system.timeZone !== undefined ? { timeZone: system.timeZone as string } : {}) };
}

export async function parseAuditSnapshot(text: string, passphrase = ""): Promise<AuditPackage> {
  if (enc.encode(text).byteLength > MAX_BYTES) throw new Error("The snapshot exceeds the 35 MB safety limit.");
  let input: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { input = JSON.parse(text); } catch { throw new Error("The selected file is not valid JSON."); }
  if (!input || typeof input !== "object") throw new Error("Not an A.U.D.I.T. organization status snapshot.");
  if (input.format === ENCRYPTED_FORMAT) {
    if (input.version !== 1 || input.kdf?.name !== "PBKDF2" || input.kdf.hash !== "SHA-256" || input.kdf.iterations !== KDF_ITERATIONS || input.cipher?.name !== "AES-GCM" || typeof input.kdf.salt !== "string" || typeof input.cipher.iv !== "string" || typeof input.ciphertext !== "string")
      throw new Error("The encrypted snapshot format is invalid.");
    if (passphrase.length < 12) throw new Error("This snapshot is encrypted. Enter its passphrase (12+ characters), shared with you separately.");
    try {
      const material = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(input.kdf.salt, 32) as BufferSource, iterations: KDF_ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(input.cipher.iv, 32) as BufferSource, additionalData: enc.encode(ENCRYPTED_FORMAT) }, key, b64(input.ciphertext, MAX_BYTES) as BufferSource);
      const inner = await parseAuditSnapshot(new TextDecoder("utf-8", { fatal: true }).decode(clear));
      return { ...inner, encrypted: true };
    } catch (e) {
      if (e instanceof Error && /safety limit|invalid binary/.test(e.message)) throw e;
      throw new Error("The encrypted snapshot could not be opened. Confirm the passphrase and file integrity.");
    }
  }
  const raw = input.payload;
  if (!raw || typeof raw !== "object") throw new Error("The snapshot payload is missing. Is this a .audit-status.json file?");
  const sys = raw.system;
  if (raw.format !== PLAIN_FORMAT || raw.version !== 1 || !sys || !Array.isArray(raw.users) || raw.users.length > 100000) throw new Error("The snapshot format or record count is invalid. RAMP reads A.U.D.I.T. organization status snapshots.");
  const organization = clean(raw.organization, 200), generated = Date.parse(clean(raw.generatedAtUtc, 50));
  if (!organization || !Number.isFinite(generated)) throw new Error("The organization or generation time is invalid.");
  const users: AuditUser[] = raw.users.map((u: any, i: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!u || typeof u !== "object") throw new Error(`User record ${i + 1} is invalid.`);
    const last = clean(u.last, 100), first = clean(u.first, 100);
    if (!last || !first) throw new Error(`User record ${i + 1} is missing a name.`);
    const artifacts = Array.isArray(u.artifacts) ? u.artifacts.slice(0, 100).map((a: any, j: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const kind = clean(a?.kind, 100), filename = clean(a?.filename, 500);
      if (!kind || !filename) throw new Error(`Artifact ${j + 1} for user ${i + 1} is incomplete.`);
      return { kind, filename };
    }) : [];
    const exceptions = Array.isArray(u.exceptions) ? u.exceptions.slice(0, 100).map((x: any) => ({ artifact: clean(x?.artifact, 100), reason: clean(x?.reason, 500), expiresOn: clean(x?.expiresOn, 20) })).filter((x: AuditException) => x.artifact && x.reason && x.expiresOn) : []; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { id: clean(u.id, 100) || `imported-${i + 1}`, last, first, middle: clean(u.middle, 20), email: clean(u.email, 254), disabled: u.disabled === true, roles: textArray(u.roles, 10, 100), privilegedTypes: textArray(u.privilegedTypes, 50, 100), artifacts, exceptions };
  });
  const payload: AuditPayload = { format: PLAIN_FORMAT, version: 1, generatedAtUtc: new Date(generated).toISOString(), applicationVersion: clean(raw.applicationVersion, 50), ruleSetVersion: clean(raw.ruleSetVersion, 100), system: { id: clean(sys.id, 100), name: clean(sys.name, 200), type: clean(sys.type, 200), ...systemSettings(sys) }, organization, users };
  if (!payload.system.id || !payload.system.name) throw new Error("The information-system identity is invalid.");
  const expected = await sha256Hex(enc.encode(JSON.stringify(payload)));
  const actual = clean(input.contentSha256, 64).toLowerCase();
  if (actual !== expected) throw new Error("The snapshot failed its SHA-256 integrity check. Export it again from the authoritative A.U.D.I.T. database.");
  return { payload, contentSha256: actual, encrypted: false };
}

/* ---------- Judging each user's evidence, as A.U.D.I.T. does ---------- */

export type ReqStatus = "Current" | "Due Soon" | "Overdue" | "Missing";
export type ReqResult = { status: ReqStatus; label: string; date?: string; due?: string; days?: number; exception?: { reason: string; expiresOn: string } };
export type UserEval = { user: AuditUser; required: string[]; status: Record<string, ReqResult>; compliant: boolean; privileged: boolean };

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** The registry key a snapshot's custom evidence types are recognized under while it is judged. */
const snapshotKey = (p: Pick<AuditPayload, "system">) => `snapshot:${p.system.id}`;

/** Newest evidence of a type by filename date: PDFs and ZIPs only, never future-dated, and not a disabled user's SAAR for an active one. */
function newestEvidence(user: AuditUser, kind: string, asOf: Date, key: string) {
  let match: { filename: string; date: Date } | undefined;
  for (const a of user.artifacts) {
    if (canonicalArtifactKind(a.kind) !== kind) continue;
    const lower = a.filename.toLowerCase();
    if (!lower.endsWith(".pdf") && !lower.endsWith(".zip")) continue;
    if (kind === "SAAR" && !user.disabled && disabledSaarFilename(a.filename)) continue;
    if (!filenameMatchesKind(a.filename, kind, key)) continue;
    const date = parseDate(a.filename);
    if (!date || evidenceDateIsInFuture(date, asOf)) continue;
    if (!match || date.getTime() > match.date.getTime()) match = { filename: a.filename, date };
  }
  return match;
}

/** Every user in a snapshot, judged under the snapshot's own system policy and time zone (A.U.D.I.T.'s built-in rules when it has none). */
export function evaluateSnapshot(payload: Pick<AuditPayload, "system" | "users">, asOf = new Date()): UserEval[] {
  const policy = payload.system.requirementPolicy ?? defaultRequirementPolicy;
  const zone = payload.system.timeZone ?? fallbackTimeZone();
  const key = snapshotKey(payload);
  // A.U.D.I.T. recognizes custom evidence types by filename through a registry; set it for this snapshot (synchronous, so nothing interleaves).
  registerSystemCustomEvidenceTypes([{ id: key, types: policy.customTypes ?? [] }]);
  const soon = dueSoonDaysUnder(policy), today = localDayNumber(asOf, zone);
  return payload.users.map((user) => {
    const required = requiredKindsUnder(policy, user);
    const status: Record<string, ReqResult> = {};
    for (const kind of required) {
      const ev = newestEvidence(user, kind, asOf, key);
      const exc = user.exceptions.filter((x) => x.artifact === kind && (dayNumberOfCalendarDate(x.expiresOn) ?? -Infinity) >= today).sort((a, b) => b.expiresOn.localeCompare(a.expiresOn))[0];
      const label = kindLabelUnder(policy, kind);
      let r: ReqResult;
      if (!ev) r = { status: "Missing", label };
      else {
        const s = evidenceStatusAt(kind, ev.date, asOf, zone, policy), days = evidenceDaysToDue(kind, ev.date, asOf, zone, policy), due = requirementDueDate(kind, ev.date, policy);
        r = { status: s === "Overdue" ? "Overdue" : days !== undefined && days >= 0 && days <= soon ? "Due Soon" : "Current", label, date: iso(ev.date), ...(due ? { due: iso(due) } : {}), ...(days !== undefined ? { days } : {}) };
      }
      if (exc) r.exception = { reason: exc.reason, expiresOn: exc.expiresOn };
      status[kind] = r;
    }
    // A.U.D.I.T.: every required item current (Due Soon is still current); an exception is shown but doesn't make the user compliant.
    const compliant = !user.disabled && required.length > 0 && required.every((k) => status[k].status === "Current" || status[k].status === "Due Soon");
    return { user, required, status, compliant, privileged: user.roles.includes("Privileged") };
  });
}

/** Which 800-53 Rev 5 controls A.U.D.I.T.'s built-in evidence types provide evidence for (a system's custom types map to none). */
export const CONTROL_MAP: { control: string; kinds: string[]; privilegedOnly?: boolean; rationale: string }[] = [
  { control: "ac-2", kinds: ["SAAR"], rationale: "System Authorization Access Requests document approval of account creation and role assignment (AC-2c, e, f)." },
  { control: "ac-2.7", kinds: ["SAAR"], privilegedOnly: true, rationale: "Privileged SAARs document privileged account approval by role (AC-2(7))." },
  { control: "ps-6", kinds: ["User Agreement"], rationale: "Signed user agreements are access agreements reviewed and re-signed annually (PS-6)." },
  { control: "pl-4", kinds: ["User Agreement"], rationale: "User agreements carry the rules of behavior acknowledgment (PL-4)." },
  { control: "at-2", kinds: ["DoD Cyber Cert"], rationale: "Annual DoD Cyber Awareness certificates show literacy training and awareness (AT-2)." },
  { control: "at-3", kinds: ["Privileged User Training Cert", "DTA Training", "8140 Cert Memo"], privilegedOnly: true, rationale: "Privileged-user, DTA training and 8140 qualification show role-based training (AT-3)." },
  { control: "pm-13", kinds: ["8140 Cert Memo"], privilegedOnly: true, rationale: "DoDM 8140.03 qualification memos support the security workforce program (PM-13)." },
  { control: "at-4", kinds: ["SAAR", "DoD Cyber Cert", "User Agreement", "8140 Cert Memo", "Privileged User Training Cert", "DTA Training"], rationale: "A.U.D.I.T. is the training and access record system; the snapshot is evidence that records are retained (AT-4)." },
];

const met = (r: ReqResult) => r.status === "Current" || r.status === "Due Soon";
export function controlEvidence(evals: UserEval[]) {
  return CONTROL_MAP.map((m) => {
    const users = evals.filter((e) => !e.user.disabled && (!m.privilegedOnly || e.privileged) && m.kinds.some((k) => e.required.includes(k)));
    const ok = (e: UserEval) => m.kinds.filter((k) => e.required.includes(k)).every((k) => met(e.status[k]));
    const compliant = users.filter(ok).length;
    return { ...m, applicable: users.length, compliant, pct: users.length ? Math.round((compliant / users.length) * 1000) / 10 : null, gaps: users.filter((e) => !ok(e)) };
  });
}
