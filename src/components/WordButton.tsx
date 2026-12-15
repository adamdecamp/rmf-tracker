"use client";
// "Download as Word" beside a report's print button: the report as shown (what printing would give) reduced to
// headings, paragraphs, lists and tables, and sent to the server, which writes the .docx with the classification
// marking on every page and records the export in the audit log.
import { useState } from "react";
import type { Block, Run } from "@/lib/docx-core";

type Fmt = { b?: boolean; i?: boolean; mono?: boolean; pre?: boolean };
// What printing leaves out (globals.css @media print), the system's heading, and form controls.
const SKIP = ".noprint, .side, .steps, .tabs, .subtabs, .banner, .head, .flash, nav, script, style, button, select, input, textarea, svg, [hidden], [aria-hidden=true]";
const BLOCK = /^(block|flex|grid|list-item|table|flow-root)/;

function fmtOf(el: Element, f: Fmt): Fmt {
  const cs = getComputedStyle(el);
  return {
    b: f.b || Number(cs.fontWeight) >= 600 || /^(B|STRONG|TH)$/.test(el.tagName),
    i: f.i || cs.fontStyle === "italic",
    mono: f.mono || /mono|consol|courier/i.test(cs.fontFamily),
    pre: /^pre/.test(cs.whiteSpace),
  };
}
const skipped = (el: Element) => el.matches(SKIP) || getComputedStyle(el).display === "none";
const isBlock = (el: Element) => BLOCK.test(getComputedStyle(el).display) || /^(P|DIV|H\d|TABLE|UL|OL|LI|PRE|TR)$/.test(el.tagName);

/** The text of some nodes as runs; a block inside starts a new line. */
function runsOf(nodes: Node[], fmt: Fmt): Run[] {
  const out: Run[] = [];
  let br = false;
  const push = (t: string, f: Fmt) => {
    if (!t) return;
    const r: Run = { t, ...(f.b && { b: true }), ...(f.i && { i: true }), ...(f.mono && { mono: true }) };
    if (br && out.length) r.br = true;
    br = false;
    const last = out[out.length - 1];
    if (last && !r.br && !!last.b === !!r.b && !!last.i === !!r.i && !!last.mono === !!r.mono) last.t += t;
    else out.push(r);
  };
  const rec = (list: Iterable<Node>, f: Fmt) => {
    for (const n of list) {
      if (n.nodeType === Node.TEXT_NODE) { push(f.pre ? n.textContent ?? "" : (n.textContent ?? "").replace(/\s+/g, " "), f); continue; }
      if (!(n instanceof Element) || skipped(n)) continue;
      if (n.tagName === "BR") { br = true; continue; }
      const blk = isBlock(n);
      if (blk) br = true;
      rec(n.childNodes, fmtOf(n, f));
      if (blk) br = true;
    }
  };
  rec(nodes, fmt);
  // Trim the space around lines.
  for (let i = 0; i < out.length; i++) {
    if (i === 0 || out[i].br) out[i].t = out[i].t.replace(/^ +/, "");
    if (i === out.length - 1 || out[i + 1].br) out[i].t = out[i].t.replace(/ +$/, "");
  }
  return out.filter((r, i) => r.t || (r.br && i > 0));
}
const hasText = (rs: Run[]) => rs.some((r) => r.t.trim());

/** A report's content as blocks. */
export function reportBlocks(root: Element): Block[] {
  const out: Block[] = [];
  const walk = (el: Element, f: Fmt) => {
    let pending: Node[] = [];
    const flush = () => { if (pending.length) { const runs = runsOf(pending, f); if (hasText(runs)) out.push({ k: "p", runs }); pending = []; } };
    for (const n of el.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) { pending.push(n); continue; }
      if (!(n instanceof Element) || skipped(n)) continue;
      if (!isBlock(n) && n.tagName !== "BR") { pending.push(n); continue; }
      if (n.tagName === "BR") { pending.push(n); continue; }
      flush();
      const nf = fmtOf(n, f);
      const h = /^H([1-6])$/.exec(n.tagName);
      if (h) {
        const runs = runsOf([...n.childNodes], { ...nf, b: false });
        if (hasText(runs)) out.push(n.classList.contains("doc-title") || h[1] === "1" ? { k: "title", runs } : { k: "h", level: Math.min(3, Number(h[1]) - 1) as 1 | 2 | 3, runs });
      } else if (n.tagName === "TABLE") {
        const rows = [...n.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr, :scope > tfoot > tr")].filter((tr) => !skipped(tr)).map((tr) => ({
          head: tr.parentElement?.tagName === "THEAD",
          cells: [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName) && !c.matches(SKIP)).map((c) => runsOf([...c.childNodes], fmtOf(c, nf))),
        })).filter((r) => r.cells.length);
        if (rows.length) out.push({ k: "table", rows: rows.map((r) => (r.head ? r : { cells: r.cells })) });
      } else if (n.tagName === "UL" || n.tagName === "OL") {
        for (const li of n.children) if (li.tagName === "LI" && !skipped(li)) { const runs = runsOf([...li.childNodes], fmtOf(li, nf)); if (hasText(runs)) out.push({ k: "p", runs, bullet: true }); }
      } else walk(n, nf);
    }
    flush();
  };
  walk(root, {});
  return out;
}

export function WordButton({ page }: { page: string }) {
  const [state, setState] = useState<{ busy: boolean; msg: string }>({ busy: false, msg: "" });
  async function go() {
    const main = document.querySelector("main");
    if (!main) return;
    setState({ busy: true, msg: "" });
    try {
      const title = document.querySelector("main h2.doc-title")?.textContent?.trim() || document.title;
      const res = await fetch(`/api${page.replace(/^\/systems\/(\d+).*$/, "/systems/$1")}/word`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page, title, blocks: reportBlocks(main) }) });
      if (!res.ok) { const j = await res.json().catch(() => null); setState({ busy: false, msg: j?.message || "The Word copy could not be made." }); return; }
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "report.docx";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState({ busy: false, msg: `Downloaded ${name}.` });
    } catch {
      setState({ busy: false, msg: "The Word copy could not be made." });
    }
  }
  return (
    <>
      <button type="button" className="noprint" onClick={() => void go()} disabled={state.busy}>{state.busy ? "Making the Word copy…" : "Download as Word"}</button>
      <span className="small noprint" role="status">{state.msg}</span>
    </>
  );
}
