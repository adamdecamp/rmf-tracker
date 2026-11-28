// Accessibility self-check (Section 508 / WCAG 2.0 AA) used for docs/ACCESSIBILITY.md.
// Run it in the browser on a signed-in page: paste it into the developer console, or serve it and eval() it per page.
// It returns { url, issues }. An empty issues list means none of the automated checks failed; it does not replace
// testing with assistive technology.
// Lightweight WCAG 2.0 AA checks run in the page. Returns { url, issues: [{rule, sc, count, examples}] }.
(() => {
  const issues = {};
  const add = (rule, sc, el, note) => {
    const k = `${sc} ${rule}`;
    issues[k] ??= { rule, sc, count: 0, examples: [] };
    issues[k].count++;
    if (issues[k].examples.length < 4) issues[k].examples.push(note ?? describe(el));
  };
  const describe = (el) => {
    if (!el) return "";
    const id = el.id ? `#${el.id}` : "";
    const name = el.getAttribute?.("name") ? `[name=${el.getAttribute("name")}]` : "";
    const txt = (el.innerText || el.value || "").trim().slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${name}${txt ? ` "${txt}"` : ""}`;
  };
  const visible = (el) => { const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden") return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 || el.closest("details:not([open])"); };
  const accName = (el) => {
    const lb = el.getAttribute("aria-labelledby");
    if (lb) return lb.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? "").join(" ").trim();
    if (el.getAttribute("aria-label")) return el.getAttribute("aria-label").trim();
    if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) {
      if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return l.textContent.trim(); }
      const wrap = el.closest("label"); if (wrap) return wrap.textContent.trim();
      if (el.type === "submit" || el.type === "button") return (el.value || "").trim();
      return (el.getAttribute("title") || "").trim();
    }
    const t = (el.textContent || "").trim();
    if (t) return t;
    const img = el.querySelector?.("img[alt]"); if (img) return img.alt.trim();
    return (el.getAttribute("title") || "").trim();
  };

  // 3.1.1 language, 2.4.2 title
  if (!document.documentElement.lang) add("html has no lang", "3.1.1", document.documentElement, "<html>");
  if (!document.title.trim()) add("page has no title", "2.4.2", null, "<title>");
  // 1.1.1 images
  for (const img of document.querySelectorAll("img")) if (!img.hasAttribute("alt")) add("image without alt", "1.1.1", img);
  for (const svg of document.querySelectorAll("svg")) if (!svg.closest("[aria-hidden=true]") && !svg.getAttribute("aria-label") && !svg.querySelector("title") && svg.getAttribute("aria-hidden") !== "true" && !svg.closest("a,button")) add("svg without name or aria-hidden", "1.1.1", svg, "svg");
  // 4.1.2 / 1.3.1 / 3.3.2 form fields
  for (const el of document.querySelectorAll("input:not([type=hidden]), select, textarea")) {
    if (!visible(el)) continue;
    if (!accName(el)) add("form field without a label", "1.3.1/4.1.2", el);
  }
  // 4.1.2 / 2.4.4 buttons and links
  for (const el of document.querySelectorAll("button, a[href], [role=button]")) {
    if (!visible(el)) continue;
    if (!accName(el)) add("button or link without a name", "4.1.2/2.4.4", el, el.outerHTML.slice(0, 80));
  }
  const vague = /^(click here|here|more|link|edit|delete|remove|×|x)$/i;
  for (const el of document.querySelectorAll("a[href], button")) {
    if (!visible(el)) continue;
    const n = accName(el);
    if (vague.test(n) && !el.getAttribute("aria-label")) add(`ambiguous name "${n}" (needs context)`, "2.4.4", el);
  }
  // 4.1.1 duplicate ids
  const ids = {};
  for (const el of document.querySelectorAll("[id]")) ids[el.id] = (ids[el.id] ?? 0) + 1;
  for (const [id, n] of Object.entries(ids)) if (n > 1) add("duplicate id", "4.1.1", null, `#${id} x${n}`);
  // 1.3.1 headings
  const hs = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible);
  if (!hs.some((h) => h.tagName === "H1")) add("no h1 on the page", "1.3.1/2.4.6", null, "headings: " + hs.slice(0, 4).map((h) => h.tagName).join(","));
  let prev = 0;
  for (const h of hs) { const l = Number(h.tagName[1]); if (prev && l > prev + 1) add(`heading level skips h${prev} to h${l}`, "1.3.1", h); prev = l; }
  for (const h of hs) if (!h.textContent.trim()) add("empty heading", "2.4.6", h);
  // 1.3.1 landmarks, 2.4.1 bypass
  if (!document.querySelector("main,[role=main]")) add("no main landmark", "1.3.1", null, "main");
  if (!document.querySelector("nav,[role=navigation]") && document.querySelector(".side")) add("navigation not in a nav landmark", "1.3.1", null, "nav");
  const first = [...document.querySelectorAll("a[href],button,input,select,textarea")].find(visible);
  if (document.querySelector(".side") && !(first && first.tagName === "A" && /^#/.test(first.getAttribute("href") ?? ""))) add("no skip link before navigation", "2.4.1", first);
  // 1.3.1 tables
  for (const t of document.querySelectorAll("table")) {
    if (!visible(t)) continue;
    if (t.querySelectorAll("tr").length > 1 && !t.querySelector("th") && !t.getAttribute("role")) add("data table without header cells", "1.3.1", t, "table: " + (t.textContent || "").trim().slice(0, 40));
  }
  for (const th of document.querySelectorAll("th")) if (!th.textContent.trim() && !th.getAttribute("aria-label")) add("empty table header", "1.3.1", th, "th");
  // 2.4.3 positive tabindex
  for (const el of document.querySelectorAll("[tabindex]")) if (Number(el.getAttribute("tabindex")) > 0) add("positive tabindex", "2.4.3", el);
  // 4.1.2 details/summary, role misuse
  for (const el of document.querySelectorAll("summary")) if (!el.textContent.trim()) add("empty summary", "4.1.2", el);

  // 1.4.3 contrast
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const blend = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } if (getComputedStyle(e).backgroundImage !== "none") return null; }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    if (stack.length && stack[stack.length - 1].a >= 1) bg = stack.pop();
    while (stack.length) bg = blend(stack.pop(), bg);
    return bg;
  };
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || seen.has(el) || !visible(el) || el.closest("details:not([open])") || el.closest("[aria-hidden=true]")) continue;
    seen.add(el);
    const s = getComputedStyle(el);
    if (s.opacity === "0") continue;
    const fg0 = parse(s.color); if (!fg0) continue;
    const bg = bgOf(el); if (!bg) continue;
    let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const fg = blend({ ...fg0, a: fg0.a * op }, bg);
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const need = large ? 3 : 4.5;
    if (el.disabled || el.closest("[disabled],fieldset:disabled")) continue; // inactive UI components are exempt
    if (ratio < need) add(`text contrast ${ratio.toFixed(2)}:1 < ${need}:1`, "1.4.3", el, `${describe(el)} ${s.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`);
  }
  // 2.4.7 focus visible: does the stylesheet define a focus style?
  const rules = [...document.styleSheets].flatMap((sh) => { try { return [...sh.cssRules]; } catch { return []; } });
  if (!rules.some((r) => /:focus(-visible)?/.test(r.selectorText ?? ""))) add("no :focus or :focus-visible styles defined", "2.4.7", null, "stylesheet");
  for (const r of rules) if (/:focus/.test(r.selectorText ?? "") && !/^main:focus$/.test(r.selectorText ?? "") && /outline:\s*(none|0)/.test(r.cssText) && !/box-shadow|border/.test(r.cssText)) add("focus outline removed without replacement", "2.4.7", null, r.selectorText);

  return { url: location.pathname + location.search, issues: Object.values(issues).sort((a, b) => a.sc.localeCompare(b.sc)) };
})();
