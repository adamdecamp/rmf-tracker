// Reads R.A.P.T.O.R. ".raptor-status.json" organization snapshots (format version 1, plain or
// AES-256-GCM encrypted) and evaluates each user against RAPTOR's rule set. Mirrors
// usertracking/app/organization-status-package.ts, user-requirements.ts and compliance-rules.ts.

export const PLAIN_FORMAT = "RAPTOR Organization Status";
export const ENCRYPTED_FORMAT = "RAPTOR Encrypted Organization Status";
const KDF_ITERATIONS = 600_000;
const MAX_BYTES = 35 * 1024 * 1024;

export type RaptorUser = { id: string; last: string; first: string; middle: string; email: string; disabled: boolean; roles: string[]; privilegedTypes: string[]; artifacts: { kind: string; filename: string }[]; exceptions: { artifact: string; reason: string; expiresOn: string }[] };
export type RaptorPayload = { format: string; version: 1; generatedAtUtc: string; applicationVersion: string; ruleSetVersion: string; system: { id: string; name: string; type: string }; organization: string; users: RaptorUser[] };
export type RaptorPackage = { payload: RaptorPayload; contentSha256: string; encrypted: boolean };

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

export async function parseRaptorSnapshot(text: string, passphrase = ""): Promise<RaptorPackage> {
  if (enc.encode(text).byteLength > MAX_BYTES) throw new Error("The snapshot exceeds the 35 MB safety limit.");
  let input: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { input = JSON.parse(text); } catch { throw new Error("The selected file is not valid JSON."); }
  if (!input || typeof input !== "object") throw new Error("Not a R.A.P.T.O.R. organization status snapshot.");
  if (input.format === ENCRYPTED_FORMAT) {
    if (input.version !== 1 || input.kdf?.name !== "PBKDF2" || input.kdf.hash !== "SHA-256" || input.kdf.iterations !== KDF_ITERATIONS || input.cipher?.name !== "AES-GCM" || typeof input.kdf.salt !== "string" || typeof input.cipher.iv !== "string" || typeof input.ciphertext !== "string")
      throw new Error("The encrypted snapshot format is invalid.");
    if (passphrase.length < 12) throw new Error("This snapshot is encrypted. Enter its passphrase (12+ characters), shared with you separately.");
    try {
      const material = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(input.kdf.salt, 32) as BufferSource, iterations: KDF_ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(input.cipher.iv, 32) as BufferSource, additionalData: enc.encode(ENCRYPTED_FORMAT) }, key, b64(input.ciphertext, MAX_BYTES) as BufferSource);
      const inner = await parseRaptorSnapshot(new TextDecoder("utf-8", { fatal: true }).decode(clear));
      return { ...inner, encrypted: true };
    } catch (e) {
      if (e instanceof Error && /safety limit|invalid binary/.test(e.message)) throw e;
      throw new Error("The encrypted snapshot could not be opened. Confirm the passphrase and file integrity.");
    }
  }
  const raw = input.payload;
  if (!raw || typeof raw !== "object") throw new Error("The snapshot payload is missing. Is this a .raptor-status.json file?");
  const sys = raw.system;
  if (raw.format !== PLAIN_FORMAT || raw.version !== 1 || !sys || !Array.isArray(raw.users) || raw.users.length > 100000) throw new Error("The snapshot format or record count is invalid.");
  const organization = clean(raw.organization, 200), generated = Date.parse(clean(raw.generatedAtUtc, 50));
  if (!organization || !Number.isFinite(generated)) throw new Error("The organization or generation time is invalid.");
  const users: RaptorUser[] = raw.users.map((u: any, i: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!u || typeof u !== "object") throw new Error(`User record ${i + 1} is invalid.`);
    const last = clean(u.last, 100), first = clean(u.first, 100);
    if (!last || !first) throw new Error(`User record ${i + 1} is missing a name.`);
    const artifacts = Array.isArray(u.artifacts) ? u.artifacts.slice(0, 100).map((a: any, j: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const kind = clean(a?.kind, 100), filename = clean(a?.filename, 500);
      if (!kind || !filename) throw new Error(`Artifact ${j + 1} for user ${i + 1} is incomplete.`);
      return { kind, filename };
    }) : [];
    const exceptions = Array.isArray(u.exceptions) ? u.exceptions.slice(0, 100).map((x: any) => ({ artifact: clean(x?.artifact, 100), reason: clean(x?.reason, 500), expiresOn: clean(x?.expiresOn, 20) })).filter((x: { artifact: string; reason: string; expiresOn: string }) => x.artifact && x.reason && x.expiresOn) : []; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { id: clean(u.id, 100) || `imported-${i + 1}`, last, first, middle: clean(u.middle, 20), email: clean(u.email, 254), disabled: u.disabled === true, roles: textArray(u.roles, 10, 100), privilegedTypes: textArray(u.privilegedTypes, 50, 100), artifacts, exceptions };
  });
  const payload: RaptorPayload = { format: PLAIN_FORMAT, version: 1, generatedAtUtc: new Date(generated).toISOString(), applicationVersion: clean(raw.applicationVersion, 50), ruleSetVersion: clean(raw.ruleSetVersion, 100), system: { id: clean(sys.id, 100), name: clean(sys.name, 200), type: clean(sys.type, 200) }, organization, users };
  if (!payload.system.id || !payload.system.name) throw new Error("The information-system identity is invalid.");
  const expected = await sha256Hex(enc.encode(JSON.stringify(payload)));
  const actual = clean(input.contentSha256, 64).toLowerCase();
  if (actual !== expected) throw new Error("The snapshot failed its SHA-256 integrity check. Export it again from the authoritative R.A.P.T.O.R. database.");
  return { payload, contentSha256: actual, encrypted: false };
}

/* ---------- RAPTOR rule set ---------- */

export const KINDS = ["SAAR", "DoD Cyber Cert", "User Agreement", "8140 Cert Memo", "Privileged User Training Cert", "DTA Training"] as const;
const ANNUAL = new Set(["DoD Cyber Cert", "User Agreement", "8140 Cert Memo", "Privileged User Training Cert", "DTA Training"]);

export function canonicalKind(kind: string) {
  const n = kind.trim().toUpperCase();
  if (n === "GEN USER AGREEMENT" || n === "GEN AND PRIV AGREEMENT") return "User Agreement";
  if (n === "DTA TRAINING CERT") return "DTA Training";
  if (n === "8140 CERTIFICATION MEMO") return "8140 Cert Memo";
  if (n === "PRIVILEGED USER TRAINING") return "Privileged User Training Cert";
  return KINDS.find((k) => k.toUpperCase() === n) ?? kind;
}
const normType = (t: string) => t.replace(/[\r\n\u0000-\u001f\u007f]/g, " ").trim().replace(/^_+/, "").trim().toUpperCase();

export function requiredKinds(u: { roles: string[]; privilegedTypes: string[] }) {
  const req: string[] = ["SAAR", "DoD Cyber Cert", "User Agreement"];
  if (!u.roles.includes("Privileged")) return req;
  const types = u.privilegedTypes.map(normType).filter(Boolean);
  const dtaOnly = types.length > 0 && types.every((t) => t === "DTA");
  if (!dtaOnly) req.push("8140 Cert Memo");
  req.push("Privileged User Training Cert");
  if (types.includes("DTA")) req.push("DTA Training");
  return req;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Canonical RAPTOR filenames end in _DDMMMYYYY (e.g. Doe_Jane_(ORG)_SAAR_06OCT2026.pdf). */
export function filenameDate(filename: string): Date | undefined {
  const m = filename.toUpperCase().match(/(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{4})(?=[^A-Z0-9]|$)/g);
  if (!m) return;
  const last = m[m.length - 1];
  const d = new Date(Date.UTC(+last.slice(5, 9), MONTHS.indexOf(last.slice(2, 5)), +last.slice(0, 2)));
  if (d.getUTCDate() !== +last.slice(0, 2)) return;
  if (d.getTime() > Date.now() + 2 * 86400000) return; // future-dated evidence never counts
  return d;
}

export type ReqStatus = "Current" | "Due Soon" | "Overdue" | "Missing" | "Present" | "Exception";
export type UserEval = { user: RaptorUser; required: string[]; status: Record<string, { status: ReqStatus; date?: string; due?: string; days?: number }>; compliant: boolean; privileged: boolean };

const dayNum = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000);

export function evaluateUser(user: RaptorUser, asOf = new Date()): UserEval {
  const required = requiredKinds(user);
  const today = dayNum(asOf);
  const status: UserEval["status"] = {};
  for (const kind of required) {
    const dates = user.artifacts.filter((a) => canonicalKind(a.kind) === kind).map((a) => filenameDate(a.filename)).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime());
    const hasAny = user.artifacts.some((a) => canonicalKind(a.kind) === kind);
    const exc = user.exceptions.find((x) => canonicalKind(x.artifact) === kind && x.expiresOn >= asOf.toISOString().slice(0, 10));
    let s: UserEval["status"][string];
    if (!ANNUAL.has(kind)) s = hasAny ? { status: "Present", date: dates[0]?.toISOString().slice(0, 10) } : { status: "Missing" };
    else if (!dates.length) s = { status: "Missing" };
    else {
      const due = new Date(dates[0]); due.setUTCFullYear(due.getUTCFullYear() + 1);
      const days = dayNum(due) - today;
      s = { status: days < 0 ? "Overdue" : days <= 30 ? "Due Soon" : "Current", date: dates[0].toISOString().slice(0, 10), due: due.toISOString().slice(0, 10), days };
    }
    if (exc && (s.status === "Missing" || s.status === "Overdue")) s = { ...s, status: "Exception" };
    status[kind] = s;
  }
  const ok = (x: ReqStatus) => x === "Current" || x === "Due Soon" || x === "Present" || x === "Exception";
  return { user, required, status, compliant: !user.disabled && required.every((k) => ok(status[k].status)), privileged: user.roles.includes("Privileged") };
}

/** Which 800-53 Rev 5 controls each RAPTOR requirement provides evidence for. */
export const CONTROL_MAP: { control: string; kinds: string[]; privilegedOnly?: boolean; rationale: string }[] = [
  { control: "ac-2", kinds: ["SAAR"], rationale: "System Authorization Access Requests document approval of account creation and role assignment (AC-2c, e, f)." },
  { control: "ac-2.7", kinds: ["SAAR"], privilegedOnly: true, rationale: "Privileged SAARs document privileged account approval by role (AC-2(7))." },
  { control: "ps-6", kinds: ["User Agreement"], rationale: "Signed user agreements are access agreements reviewed and re-signed annually (PS-6)." },
  { control: "pl-4", kinds: ["User Agreement"], rationale: "User agreements carry the rules of behavior acknowledgment (PL-4)." },
  { control: "at-2", kinds: ["DoD Cyber Cert"], rationale: "Annual DoD Cyber Awareness certificates show literacy training and awareness (AT-2)." },
  { control: "at-3", kinds: ["Privileged User Training Cert", "DTA Training", "8140 Cert Memo"], privilegedOnly: true, rationale: "Privileged-user, DTA training and 8140 qualification show role-based training (AT-3)." },
  { control: "pm-13", kinds: ["8140 Cert Memo"], privilegedOnly: true, rationale: "DoDM 8140.03 qualification memos support the security workforce program (PM-13)." },
  { control: "at-4", kinds: ["SAAR", "DoD Cyber Cert", "User Agreement", "8140 Cert Memo", "Privileged User Training Cert", "DTA Training"], rationale: "RAPTOR is the training and access record system; the snapshot is evidence that records are retained (AT-4)." },
];

export function controlEvidence(evals: UserEval[]) {
  return CONTROL_MAP.map((m) => {
    const users = evals.filter((e) => !e.user.disabled && (!m.privilegedOnly || e.privileged) && m.kinds.some((k) => e.required.includes(k)));
    const ok = (e: UserEval) => m.kinds.filter((k) => e.required.includes(k)).every((k) => ["Current", "Due Soon", "Present", "Exception"].includes(e.status[k].status));
    const compliant = users.filter(ok).length;
    return { ...m, applicable: users.length, compliant, pct: users.length ? Math.round((compliant / users.length) * 1000) / 10 : null, gaps: users.filter((e) => !ok(e)) };
  });
}
