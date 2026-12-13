// The offline assessment workbook: the CSV it saves (only what changed, in the form the import reads) and the page itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { workbookCsv, offlineWorkbook, scriptJson, type WorkbookReq } from "../src/lib/offline-workbook-core.ts";
import { parseResults } from "../src/lib/fw-import-core.ts";

const req = (id: string, x: Partial<WorkbookReq> = {}): WorkbookReq => ({
  id, family: "AC", familyTitle: "Access Control", title: `TEST ${id}`, text: "Limit access.", examine: "", interview: "", test: "",
  objectives: [{ id: `${id.slice(6)}[a]`, text: "a", result: "" }, { id: `${id.slice(6)}[b]`, text: "b", result: "MET" }],
  result: "", note: "", partial: null, partialSet: false, evidence: [], ...x,
});

test("the saved CSV holds only what changed, and the import reads it", () => {
  const reqs = [req("AC.L2-3.1.1", { note: "Old note." }), req("AC.L2-3.1.2"), req("SC.L2-3.13.11", { objectives: [], result: "MET", partial: { when: "not FIPS-validated" } }), req("AC.L2-3.1.3")];
  const csv = workbookCsv(reqs, {
    "AC.L2-3.1.1": { objectives: { "3.1.1[a]": "NOT MET", "3.1.1[b]": "MET" } }, // b is as it was
    "AC.L2-3.1.2": { note: "=HYPERLINK(\"x\")" },
    "SC.L2-3.13.11": { result: "NOT MET", partial: true },
    "AC.L2-3.1.3": { note: "" }, // as it was
  });
  assert.equal(csv, [
    "Requirement,Objective,Result,Notes,Partially effective",
    "AC.L2-3.1.1,3.1.1[a],NOT MET,,", "AC.L2-3.1.1,,,Old note.,",
    "AC.L2-3.1.2,,,\"'=HYPERLINK(\"\"x\"\")\",",
    "SC.L2-3.13.11,,NOT MET,,Yes", "",
  ].join("\r\n"), "a spreadsheet formula is quoted so it is not run");
  const rows = csv.trim().split("\r\n").map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.slice(0, 5).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')));
  const fwReqs = reqs.map((r) => ({ id: r.id, nist: [r.id.slice(6)], objectives: r.objectives, partial: r.partial ? { points: 3, when: "", poam: true } : null })) as never;
  const p = parseResults(rows, fwReqs);
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.objectives.map((o) => [o.obj, o.result]), [["3.1.1[a]", "NOT MET"]]);
  assert.deepEqual(p.rows.map((r) => [r.req, r.result, r.partial]), [["AC.L2-3.1.1", null, false], ["AC.L2-3.1.2", null, false], ["SC.L2-3.13.11", "NOT MET", true]]);
  assert.equal(workbookCsv(reqs, {}), "Requirement,Objective,Result,Notes,Partially effective\r\n");
});

test("the page carries its data safely, makes no request, and saves the same CSV", () => {
  assert.equal(scriptJson({ t: "</script><!--\u2028&" }), '{"t":"\\u003c/script\\u003e\\u003c!--\\u2028\\u0026"}');
  const html = offlineWorkbook({ key: "k", banner: "CUI", organization: "TEST org", system: "TEST sys", assessment: "TEST <a>", target: "Level 2 (C3PAO)", uid: "", generatedAt: "2026-12-13 10:00 UTC",
    reqs: [req("AC.L2-3.1.1", { title: "</script><img src=x>", evidence: [{ title: "Policy", path: "evidence/1-policy.txt" }] })] });
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!/https?:\/\//.test(html), "no address outside the page");
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2, "the data can't close its script element");
  assert.match(html, /TEST &lt;a&gt;/);
  assert.equal((html.match(/<div class="banner/g) ?? []).length, 2);
  // The page's own copy of the CSV function gives the same file.
  const src = html.match(/var workbookCsv = ([\s\S]*?);\n  document\.getElementById\("save"\)/)![1];
  const fn = new Function(`return ${src}`)() as typeof workbookCsv;
  const r = [req("AC.L2-3.1.1")], st = { "AC.L2-3.1.1": { objectives: { "3.1.1[a]": "MET" }, note: "n" } };
  assert.equal(fn(r, st), workbookCsv(r, st));
});
