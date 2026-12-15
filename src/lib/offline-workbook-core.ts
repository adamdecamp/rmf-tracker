// The offline assessment workbook in the C3PAO evidence package: one self-contained HTML page the assessor opens from
// the unzipped package on a laptop with no network (an on-site visit, a closed area). It shows each requirement with its
// objectives, the assessment guide's methods, the current results and notes, and links to the evidence files beside it in
// the package. Results and notes entered there are kept in that browser and saved as a CSV in the form the assessment's
// import reads (Requirement, Objective, Result, Notes, Partially effective), which the assessor imports back in RAMP.
// Pure: the package (c3pao-package.ts) gathers the data.

export type WorkbookReq = {
  id: string; family: string; familyTitle: string; title: string; text: string;
  examine: string; interview: string; test: string;
  objectives: { id: string; text: string; result: string }[];
  result: string; note: string; partial: { when: string } | null; partialSet: boolean;
  evidence: { title: string; path: string }[];
};
export type WorkbookInfo = {
  key: string; banner: string; organization: string; system: string; assessment: string; target: string; uid: string; generatedAt: string;
  reqs: WorkbookReq[];
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** JSON safe inside a <script> element: no "</script>", no HTML comment openers, no line separators. */
export const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** The results CSV the page saves, from what the assessor changed (also used by the page itself, and tested here). */
export function workbookCsv(reqs: WorkbookReq[], state: Record<string, { objectives?: Record<string, string>; result?: string; note?: string; partial?: boolean }>): string {
  const q = (s: string) => (/[",\r\n]/.test(s) || /^[=+\-@\t\r]/.test(s) ? `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s);
  const rows = [["Requirement", "Objective", "Result", "Notes", "Partially effective"]];
  for (const r of reqs) {
    const st = state[r.id];
    if (!st) continue;
    const objs = st.objectives ?? {};
    const changedObjs = r.objectives.filter((o) => (objs[o.id] ?? o.result) !== o.result && objs[o.id]);
    const note = st.note ?? r.note, partial = st.partial ?? r.partialSet;
    const result = r.objectives.length ? "" : st.result ?? r.result;
    const reqChanged = note !== r.note || partial !== r.partialSet || (!r.objectives.length && result !== r.result && !!result);
    for (const o of changedObjs) rows.push([r.id, o.id, objs[o.id] ?? "", "", ""]);
    if (reqChanged || changedObjs.length) rows.push([r.id, "", result, note, r.partial ? (partial ? "Yes" : "No") : ""]);
  }
  return rows.map((row) => row.map(q).join(",")).join("\r\n") + "\r\n";
}

/** The page. Everything it needs is inside it; it makes no request, so it works opened from disk. */
export function offlineWorkbook(x: WorkbookInfo): string {
  const b = x.banner ? `<div class="banner">${esc(x.banner)}</div>` : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Offline assessment workbook: ${esc(x.assessment)}</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:0;color:#111;background:#fff}main{max-width:1100px;margin:0 auto;padding:12px 20px 40px}
.banner{background:#0a7d2c;color:#fff;text-align:center;font-weight:600;padding:3px;position:sticky;top:0;z-index:2}.banner.bottom{position:static}
h1{font-size:22px;margin:12px 0 4px}h2{font-size:17px;margin:0}.mut{color:#4a4a4a}.small{font-size:12.5px}.mono{font-family:ui-monospace,Consolas,monospace}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:end;padding:10px 0;border-bottom:1px solid #ccc;position:sticky;top:24px;background:#fff;z-index:1}
label{display:inline-flex;flex-direction:column;gap:2px;font-size:12.5px;font-weight:600}select,textarea,button{font:inherit}button{padding:6px 12px;border:1px solid #1b4f8f;background:#fff;color:#1b4f8f;border-radius:6px;cursor:pointer}button.pri{background:#1b4f8f;color:#fff}
details.req{border:1px solid #ccc;border-radius:8px;margin:10px 0;padding:0 12px}details.req>summary{cursor:pointer;padding:10px 0;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
details.req[open]>summary{border-bottom:1px solid #e3e3e3}.chip{display:inline-block;border-radius:10px;padding:0 8px;font-size:12px;font-weight:600;border:1px solid #999}
.MET{background:#e3f4ea;border-color:#2f7d4f;color:#1d5a37}.NOTMET{background:#fbe5e5;border-color:#a33;color:#7a1f1f}.NA{background:#eef;border-color:#557;color:#334}.none{color:#555}.changed{background:#fff4d6;border-color:#a77b00;color:#5c4400}
table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #d5d5d5;padding:5px 7px;vertical-align:top;text-align:left}th{background:#f3f5f8}
.methods{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;margin:8px 0}.methods div{background:#f7f7f7;border-radius:6px;padding:6px 8px}
textarea{width:100%;min-height:70px;box-sizing:border-box}:focus-visible{outline:2px solid #1b4f8f;outline-offset:2px}.pre{white-space:pre-wrap}.status{min-height:1.4em}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}.bar{background:#111}.mut{color:#bbb}th{background:#222}td,th{border-color:#444}details.req{border-color:#444}.methods div{background:#1d1d1d}button{background:#111;color:#9cc0f0;border-color:#9cc0f0}button.pri{background:#9cc0f0;color:#111}.none{color:#bbb}}
@media print{.bar{display:none}details.req{break-inside:avoid}}
</style></head><body>${b}<main>
<h1>Offline assessment workbook</h1>
<p><b>${esc(x.assessment)}</b> · ${esc(x.target)} · ${esc(x.system)} · ${esc(x.organization)}${x.uid ? ` · ${esc(x.uid)}` : ""}<br><span class="small mut">Made ${esc(x.generatedAt)} from RAMP, with the results as they stood then.</span></p>
<details><summary><b>How to use it</b></summary><ol class="small">
<li>Record each objective's result (MET, NOT MET or N/A) and the requirement's notes. A requirement follows from its objectives: NOT MET if any objective is NOT MET, MET when every one is MET or N/A (32 CFR 170.24(b)).</li>
<li>What you enter is kept in this browser on this computer, for this package, until you clear it. It is not sent anywhere: this page makes no network request.</li>
<li>When done, choose <b>Save results file</b>. It saves a CSV with only what you changed. In RAMP, open the assessment and import that file: the import shows what would change before anything is saved.</li>
<li>Evidence links open the files in the package's <span class="mono">evidence/</span> folder; keep the package unzipped with this page in <span class="mono">assess/</span>.</li></ol></details>
<div class="bar" role="region" aria-label="Workbook tools">
<label>Family<select id="fam"><option value="">All families</option></select></label>
<label>Show<select id="show"><option value="">Every requirement</option><option value="open">Not yet decided</option><option value="notmet">NOT MET</option><option value="changed">Changed here</option></select></label>
<button type="button" class="pri" id="save">Save results file</button><button type="button" id="clear">Clear my entries</button>
<span class="small status" id="status" role="status"></span></div>
<p class="small mut" id="count"></p>
<div id="list"></div>
<noscript><p><b>This workbook needs JavaScript.</b> Use the results and objectives CSVs in the package's results/ folder instead.</p></noscript>
</main>${b.replace('class="banner"', 'class="banner bottom"')}
<script id="data" type="application/json">${scriptJson({ key: x.key, uid: x.uid, reqs: x.reqs })}</script>
<script>
(function () {
  var D = JSON.parse(document.getElementById("data").textContent), KEY = "ramp-offline-workbook:" + D.key;
  var S = {}; try { S = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { S = {}; }
  var store = function () { try { localStorage.setItem(KEY, JSON.stringify(S)); setStatus("Saved in this browser."); } catch (e) { setStatus("This browser would not keep the entries; save the results file often."); } };
  var setStatus = function (t) { document.getElementById("status").textContent = t; };
  var el = function (tag, attrs, kids) { var n = document.createElement(tag); for (var k in attrs || {}) { if (k === "text") n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); } (kids || []).forEach(function (c) { n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); }); return n; };
  var cls = function (r) { return r === "MET" ? "MET" : r === "NOT MET" ? "NOTMET" : r === "N/A" ? "NA" : "none"; };
  var objOf = function (r, o) { var s = S[r.id]; return (s && s.objectives && s.objectives[o.id]) || o.result; };
  var resultOf = function (r) {
    if (!r.objectives.length) { var s = S[r.id]; return (s && s.result) || r.result; }
    var v = r.objectives.map(function (o) { return objOf(r, o); });
    if (v.indexOf("NOT MET") >= 0) return "NOT MET";
    if (v.every(function (x) { return x === "MET" || x === "N/A"; })) return v.every(function (x) { return x === "N/A"; }) ? "N/A" : "MET";
    return v.some(function (x) { return x; }) ? "" : r.result;
  };
  var changed = function (r) { var s = S[r.id]; if (!s) return false; return (s.note != null && s.note !== r.note) || (s.partial != null && s.partial !== r.partialSet) || (s.result && s.result !== r.result) || r.objectives.some(function (o) { return s.objectives && s.objectives[o.id] && s.objectives[o.id] !== o.result; }); };
  var fam = document.getElementById("fam"), seen = {};
  D.reqs.forEach(function (r) { if (!seen[r.family]) { seen[r.family] = 1; fam.appendChild(el("option", { value: r.family, text: r.family + " " + r.familyTitle })); } });
  var pick = function (label, value, onchange) {
    var s = el("select", { "aria-label": label });
    [["", "Not assessed"], ["MET", "MET"], ["NOT MET", "NOT MET"], ["N/A", "N/A"]].forEach(function (p) { var o = el("option", { value: p[0], text: p[1] }); if (p[0] === (value || "")) o.selected = true; s.appendChild(o); });
    s.addEventListener("change", function () { onchange(s.value); });
    return s;
  };
  var openIds = {};
  function render() {
    var list = document.getElementById("list"), f = fam.value, show = document.getElementById("show").value, shown = 0, decided = 0;
    list.textContent = "";
    D.reqs.forEach(function (r) {
      var res = resultOf(r); if (res) decided++;
      if (f && r.family !== f) return;
      if (show === "open" && res) return;
      if (show === "notmet" && res !== "NOT MET") return;
      if (show === "changed" && !changed(r)) return;
      shown++;
      var d = el("details", { class: "req" }); if (openIds[r.id]) d.open = true;
      d.addEventListener("toggle", function () { openIds[r.id] = d.open; });
      var sum = el("summary", {}, [el("b", { class: "mono", text: r.id }), el("span", { text: r.title }), el("span", { class: "chip " + cls(res), text: res || "Not assessed" })]);
      if (changed(r)) sum.appendChild(el("span", { class: "chip changed", text: "Changed here" }));
      d.appendChild(sum);
      d.appendChild(el("p", { class: "pre", text: r.text }));
      var m = el("div", { class: "methods small" });
      [["Examine", r.examine], ["Interview", r.interview], ["Test", r.test]].forEach(function (x) { if (x[1]) m.appendChild(el("div", {}, [el("b", { text: x[0] + ": " }), x[1]])); });
      if (m.childNodes.length) d.appendChild(m);
      if (r.objectives.length) {
        var t = el("table", { class: "small" }), hb = el("tr", {}, [el("th", { scope: "col", text: "Objective" }), el("th", { scope: "col", text: "Determination statement" }), el("th", { scope: "col", text: "Result" })]);
        t.appendChild(el("thead", {}, [hb]));
        var tb = el("tbody");
        r.objectives.forEach(function (o) {
          tb.appendChild(el("tr", {}, [el("td", { class: "mono", text: o.id }), el("td", { text: o.text }), el("td", {}, [pick("Result for " + o.id, objOf(r, o), function (v) {
            S[r.id] = S[r.id] || {}; S[r.id].objectives = S[r.id].objectives || {};
            if (v && v !== o.result) S[r.id].objectives[o.id] = v; else delete S[r.id].objectives[o.id];
            store(); render();
          })])]));
        });
        t.appendChild(tb); d.appendChild(t);
      } else {
        d.appendChild(el("label", {}, ["Requirement result", pick("Result for " + r.id, (S[r.id] && S[r.id].result) || r.result, function (v) { S[r.id] = S[r.id] || {}; S[r.id].result = v; store(); render(); })]));
      }
      if (r.partial) {
        var cb = el("input", { type: "checkbox" }); cb.checked = S[r.id] && S[r.id].partial != null ? S[r.id].partial : r.partialSet;
        cb.addEventListener("change", function () { S[r.id] = S[r.id] || {}; S[r.id].partial = cb.checked; store(); render(); });
        d.appendChild(el("p", { class: "small" }, [el("label", { style: "flex-direction:row;gap:6px;font-weight:400" }, [cb, "Partially effective: " + r.partial.when])]));
      }
      var ta = el("textarea", { "aria-label": "Notes for " + r.id }); ta.value = S[r.id] && S[r.id].note != null ? S[r.id].note : r.note;
      ta.addEventListener("change", function () { S[r.id] = S[r.id] || {}; S[r.id].note = ta.value; store(); render(); });
      d.appendChild(el("label", { style: "display:flex;margin:6px 0" }, ["Notes", ta]));
      if (r.evidence.length) {
        var ul = el("ul", { class: "small" });
        r.evidence.forEach(function (e) { ul.appendChild(el("li", {}, [el("a", { href: "../" + e.path, target: "_blank", rel: "noopener", text: e.title }), " ", el("span", { class: "mut mono", text: e.path })])); });
        d.appendChild(el("div", { class: "small" }, [el("b", { text: "Evidence in the package" }), ul]));
      } else d.appendChild(el("p", { class: "small mut", text: "No evidence linked to this requirement." }));
      list.appendChild(d);
    });
    document.getElementById("count").textContent = decided + " of " + D.reqs.length + " requirements have a result. Showing " + shown + ".";
  }
  ${CSV_JS}
  document.getElementById("save").addEventListener("click", function () {
    var text = workbookCsv(D.reqs, S), n = text.split("\\r\\n").length - 2;
    if (n < 1) { setStatus("Nothing has changed here yet."); return; }
    var a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: "offline-results-" + (D.uid || D.key).replace(/[^A-Za-z0-9._-]+/g, "_") + ".csv" });
    document.body.appendChild(a); a.click(); a.remove();
    setStatus("Results file saved with " + n + " row(s). Import it on the assessment in RAMP.");
  });
  document.getElementById("clear").addEventListener("click", function () {
    if (!Object.keys(S).length) { setStatus("Nothing to clear."); return; }
    if (document.getElementById("clear").dataset.sure !== "1") { document.getElementById("clear").dataset.sure = "1"; document.getElementById("clear").textContent = "Clear them: are you sure?"; return; }
    S = {}; store(); document.getElementById("clear").dataset.sure = ""; document.getElementById("clear").textContent = "Clear my entries"; setStatus("Your entries are cleared."); render();
  });
  fam.addEventListener("change", render); document.getElementById("show").addEventListener("change", render);
  render();
})();
</script></body></html>`;
}

// The page's own copy of workbookCsv, so the file it saves is the one the tests check.
const CSV_JS = `var workbookCsv = ${workbookCsv.toString()};`;
