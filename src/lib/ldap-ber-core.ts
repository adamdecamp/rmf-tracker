// The small part of LDAP v3 (RFC 4511) that sign-in needs, encoded and decoded by hand in BER (X.690): simple bind,
// subtree search with an equality filter, StartTLS (RFC 4513 §3) and unbind. Pure functions over Buffers: no network.

/* ---------- encoding ---------- */

function lengthBytes(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const out: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff);
  return Buffer.from([0x80 | out.length, ...out]);
}
export const tlv = (tag: number, value: Buffer) => Buffer.concat([Buffer.from([tag]), lengthBytes(value.length), value]);
const seq = (tag: number, ...parts: Buffer[]) => tlv(tag, Buffer.concat(parts));
export function int(n: number, tag = 0x02): Buffer {
  const out: number[] = [];
  let v = n;
  do { out.unshift(v & 0xff); v = Math.floor(v / 256); } while (v > 0);
  if ((out[0] ?? 0) & 0x80) out.unshift(0); // out always has a byte (do-while)
  return tlv(tag, Buffer.from(out));
}
export const octets = (s: string | Buffer, tag = 0x04) => tlv(tag, typeof s === "string" ? Buffer.from(s, "utf8") : s);
const bool = (b: boolean) => tlv(0x01, Buffer.from([b ? 0xff : 0]));
const enumerated = (n: number) => int(n, 0x0a);

/** A search filter: equality on an attribute, presence of one, or all of several. */
export type Filter = { eq: [string, string] } | { present: string } | { and: Filter[] };
export function filterBytes(f: Filter): Buffer {
  if ("eq" in f) return seq(0xa3, octets(f.eq[0]), octets(f.eq[1]));
  if ("present" in f) return octets(f.present, 0x87);
  return seq(0xa0, ...f.and.map(filterBytes));
}

const message = (id: number, op: Buffer) => seq(0x30, int(id), op);
/** BindRequest, simple authentication. An empty password is refused here: LDAP treats it as an anonymous bind that "succeeds" (RFC 4513 §5.1.2). */
export function bindRequest(id: number, dn: string, password: string) {
  if (!password) throw new Error("A password is required.");
  return message(id, seq(0x60, int(3), octets(dn), octets(password, 0x80)));
}
export const unbindRequest = (id: number) => message(id, tlv(0x42, Buffer.alloc(0)));
export const START_TLS_OID = "1.3.6.1.4.1.1466.20037";
export const startTlsRequest = (id: number) => message(id, seq(0x77, octets(START_TLS_OID, 0x80)));
export function searchRequest(id: number, base: string, filter: Filter, attributes: string[], sizeLimit = 2, timeLimit = 10) {
  return message(id, seq(0x63, octets(base), enumerated(2), enumerated(0), int(sizeLimit), int(timeLimit), bool(false), filterBytes(filter), seq(0x30, ...attributes.map((a) => octets(a)))));
}

/* ---------- decoding ---------- */

export type Tlv = { tag: number; value: Buffer; end: number };
/** One element at `at`, or null when the buffer doesn't hold all of it yet. Throws on what isn't BER. */
export function readTlv(buf: Buffer, at = 0): Tlv | null {
  if (buf.length < at + 2) return null;
  const tag = buf.readUInt8(at);
  if ((tag & 0x1f) === 0x1f) throw new Error("LDAP: multi-byte tags are not used by LDAP.");
  let len = buf.readUInt8(at + 1), p = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error("LDAP: unsupported length encoding.");
    if (buf.length < p + n) return null;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf.readUInt8(p + i);
    p += n;
  }
  if (buf.length < p + len) return null;
  return { tag, value: buf.subarray(p, p + len), end: p + len };
}
function children(b: Buffer): Tlv[] {
  const out: Tlv[] = [];
  for (let at = 0; at < b.length;) {
    const t = readTlv(b, at);
    if (!t) throw new Error("LDAP: truncated element.");
    out.push(t); at = t.end;
  }
  return out;
}
const toInt = (b: Buffer) => { let n = 0; for (const x of b) n = n * 256 + x; return b.length && b.readUInt8(0) & 0x80 ? n - 2 ** (8 * b.length) : n; };

export type LdapResult = { code: number; matchedDN: string; message: string };
export type Entry = { dn: string; attrs: Record<string, string[]> };
export type Msg =
  | { id: number; kind: "bind" | "searchDone" | "extended"; result: LdapResult; name?: string | undefined }
  | { id: number; kind: "entry"; entry: Entry }
  | { id: number; kind: "reference" }
  | { id: number; kind: "other"; tag: number };

const result = (parts: Tlv[]): LdapResult => ({ code: toInt(parts[0]?.value ?? Buffer.alloc(0)), matchedDN: parts[1]?.value.toString("utf8") ?? "", message: parts[2]?.value.toString("utf8") ?? "" });

/** One whole LDAPMessage (from readTlv) as what sign-in needs to know. */
export function parseMessage(t: Tlv): Msg {
  if (t.tag !== 0x30) throw new Error("LDAP: expected a message.");
  const [idT, op] = children(t.value);
  if (!idT || idT.tag !== 0x02 || !op) throw new Error("LDAP: malformed message.");
  const id = toInt(idT.value);
  switch (op.tag) {
    case 0x61: return { id, kind: "bind", result: result(children(op.value)) };
    case 0x65: return { id, kind: "searchDone", result: result(children(op.value)) };
    case 0x78: {
      const parts = children(op.value);
      return { id, kind: "extended", result: result(parts), name: parts.find((p) => p.tag === 0x8a)?.value.toString("utf8") };
    }
    case 0x64: {
      const [dn, attrs] = children(op.value);
      if (!dn) throw new Error("LDAP: a search entry without a DN.");
      const out: Record<string, string[]> = {};
      for (const a of attrs ? children(attrs.value) : []) {
        const [type, vals] = children(a.value);
        if (!type) throw new Error("LDAP: an attribute without a type.");
        out[type.value.toString("utf8").toLowerCase()] = vals ? children(vals.value).map((v) => v.value.toString("utf8")) : [];
      }
      return { id, kind: "entry", entry: { dn: dn.value.toString("utf8"), attrs: out } };
    }
    case 0x73: return { id, kind: "reference" };
    default: return { id, kind: "other", tag: op.tag };
  }
}

/** Result codes worth naming to an administrator (RFC 4511 Appendix A). */
export const RESULT_NAMES: Record<number, string> = {
  0: "success", 1: "operationsError", 2: "protocolError", 3: "timeLimitExceeded", 4: "sizeLimitExceeded", 8: "strongerAuthRequired", 10: "referral",
  13: "confidentialityRequired", 32: "noSuchObject", 34: "invalidDNSyntax", 48: "inappropriateAuthentication", 49: "invalidCredentials", 50: "insufficientAccessRights",
  51: "busy", 52: "unavailable", 53: "unwillingToPerform",
};
export const resultText = (r: LdapResult) => `${RESULT_NAMES[r.code] ?? `result ${r.code}`}${r.message ? ` (${r.message.slice(0, 200)})` : ""}`;
