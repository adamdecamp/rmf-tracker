// A small XML reader for files people upload, such as CycloneDX SBOMs: elements, attributes, text and CDATA, with
// namespace prefixes dropped from names. DTDs and entity declarations are refused, and only the five predefined entities
// and numeric character references are expanded, so nothing in a file can expand into more text or fetch anything. Pure.

export type XNode = { name: string; attrs: Record<string, string>; children: XNode[]; text: string };

function decode(s: string) {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "amp") return "&"; if (k === "quot") return '"'; if (k === "apos") return "'";
    const n = k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  });
}

/** The local part of a qualified name: "bom:component" is "component". */
const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Where a tag that starts at `from` ends, skipping any ">" inside quoted attribute values. */
function tagEnd(s: string, from: number) {
  let q = "";
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === ">") return j;
  }
  return -1;
}

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    // Keep namespace declarations whole (xmlns, xmlns:bom); drop the prefix from other attributes.
    const name = m[1] ?? "";
    const k = name === "xmlns" || name.startsWith("xmlns:") ? name : local(name);
    out[k] = decode(m[2] ?? m[3] ?? "");
  }
  return out;
}

/** Parse an XML document into its root element. Throws a readable error on anything malformed or refused. */
export function parseXml(xml: string, { maxChars = 64 * 1024 * 1024, maxDepth = 256 } = {}): XNode {
  if (xml.length > maxChars) throw new Error("The XML file is too large.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("XML with a DTD or entity declarations is not accepted.");
  const top: XNode = { name: "", attrs: {}, children: [], text: "" };
  const stack: XNode[] = [top];
  const at = () => stack[stack.length - 1] ?? top; // the stack always holds top while parsing
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) { at().text += decode(xml.slice(i)); break; }
    if (lt > i) at().text += decode(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const e = xml.indexOf("-->", lt + 4);
      if (e < 0) throw new Error("An XML comment is never closed.");
      i = e + 3; continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const e = xml.indexOf("]]>", lt + 9);
      if (e < 0) throw new Error("An XML CDATA section is never closed.");
      at().text += xml.slice(lt + 9, e);
      i = e + 3; continue;
    }
    if (xml.startsWith("<?", lt)) {
      const e = xml.indexOf("?>", lt + 2);
      if (e < 0) throw new Error("An XML declaration is never closed.");
      i = e + 2; continue;
    }
    if (xml.startsWith("<!", lt)) throw new Error("The XML has a declaration that isn't accepted.");
    const gt = tagEnd(xml, lt + 1);
    if (gt < 0) throw new Error("An XML tag is never closed.");
    const raw = xml.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (raw.startsWith("/")) {
      const name = local(raw.slice(1).trim());
      const open = stack.pop();
      if (!open || open === top || open.name !== name) throw new Error(`The XML closes <${name}> where it isn't open.`);
      continue;
    }
    const self = raw.endsWith("/");
    const body = self ? raw.slice(0, -1) : raw;
    const m = /^[^\s/>]+/.exec(body);
    if (!m) throw new Error("The XML has a tag with no name.");
    const node: XNode = { name: local(m[0]), attrs: attrsOf(body.slice(m[0].length)), children: [], text: "" };
    if (at() === top && top.children.length) throw new Error("The XML has more than one root element.");
    at().children.push(node);
    if (!self) {
      if (stack.length > maxDepth) throw new Error("The XML is nested too deeply.");
      stack.push(node);
    }
  }
  if (stack.length > 1) throw new Error(`The XML never closes <${at().name}>.`);
  const [root] = top.children;
  if (!root) throw new Error("The file has no XML element.");
  return root;
}

/** Child elements by local name. */
export const kids = (n: XNode | undefined, name: string) => (n ? n.children.filter((c) => c.name === name) : []);
export const kid = (n: XNode | undefined, name: string) => n?.children.find((c) => c.name === name);
/** The trimmed text of an element, or of its first child with that name. */
export const textOf = (n: XNode | undefined, name?: string) => ((name ? kid(n, name) : n)?.text ?? "").trim();
