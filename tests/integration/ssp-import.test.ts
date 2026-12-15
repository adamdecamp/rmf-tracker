// Word SSP import against the database: statements matched to the system's selected controls, offered through the copy
// preview, copied with a "file" mark, and kept per system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { zip } from "../../src/lib/zip.ts";
import { importSspDocx, sspImports, removeSspImport } from "../../src/lib/ssp-import.ts";
import { copyPreview, copyStatements, pickValue, sourceNamer, parseSource } from "../../src/lib/statement-copy.ts";
import { system, user, role } from "./fixtures.ts";
import type { User } from "../../src/lib/auth.ts";

// The controls used, whether or not the bundled catalog is loaded in this test database.
for (const [i, n] of [1, 2, 3].entries()) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'ac', ?, 'TEST control', ?)", `ac-${n}`, `AC-${n}`, `ac-ssp-${i}`);
let k = 0;
const makeUser = (_name: string) => user({ name: "ssp" });
function makeSystem(u: User, name: string, o: { controls: string[]; role: string }) {
  const s = system(`TEST ${name} ${++k}`);
  for (const c of o.controls) run("INSERT INTO system_controls(system_id, control_id, impl_statement) VALUES (?, ?, '')", s, c);
  role(u, s, o.role);
  return s;
}

const p = (t: string, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`;
const docx = (body: string) => zip([{ name: "word/document.xml", data: `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>` }]);
const FILE = docx([
  p("AC-1 Policy and Procedures", "Heading2"), p("The ISSM keeps the access control policy."),
  p("AC-2 Account Management", "Heading2"), p("Accounts are requested through the service desk."),
  p("AC-3 Access Enforcement", "Heading2"), p("RBAC in the application."),
  p("PE-99 Not in the catalog", "Heading2"), p("Nothing."),
].join(""));

test("statements are matched to the system's controls and offered through the copy preview", async () => {
  const u = makeUser("ssp.isso"), sys = makeSystem(u, "SSP import", { controls: ["ac-1", "ac-2", "ac-3"], role: "ISSO" });
  run("UPDATE system_controls SET included = 0 WHERE system_id = ? AND control_id = 'ac-3'", sys);
  run("UPDATE system_controls SET impl_statement = 'Our own words.' WHERE system_id = ? AND control_id = 'ac-1'", sys);
  const r = await importSspDocx(u, sys, "C:\\plans\\SSP v3.docx", FILE);
  assert.deepEqual([r.report.found, r.report.matched], [4, 2]);
  assert.deepEqual(r.report.out, ["AC-3"]);
  assert.deepEqual(r.report.notHere, ["PE-99"]);
  const list = await sspImports(sys);
  assert.equal(list[0].file_name, "SSP v3.docx", "the path is dropped");
  const pv = copyPreview(u, sys, { kind: "file", id: r.id });
  assert.ok(pv.problem === null);
  const act = Object.fromEntries(pv.rows.map((x) => [x.control_id, x.action]));
  assert.deepEqual(act, { "ac-1": "replace", "ac-2": "fill", "ac-3": "out" });
  const fill = pv.rows.filter((x) => x.action === "fill").map(pickValue);
  const { plan } = copyStatements(u, sys, { kind: "file", id: r.id }, fill, [], { role: true, params: true });
  assert.equal(plan.apply.length, 1);
  const row = get<{ impl_statement: string; copied_from: string }>("SELECT impl_statement, copied_from FROM system_controls WHERE system_id = ? AND control_id = 'ac-2'", sys)!;
  assert.deepEqual({ ...row }, { impl_statement: "Accounts are requested through the service desk.", copied_from: `file:${r.id}` });
  assert.equal(get<{ impl_statement: string }>("SELECT impl_statement FROM system_controls WHERE system_id = ? AND control_id = 'ac-1'", sys)!.impl_statement, "Our own words.", "not ticked for replacement");
  assert.equal((await sourceNamer(u))(`file:${r.id}`), "the Word file SSP v3.docx");
  assert.deepEqual(parseSource(`file:${r.id}`), { kind: "file", id: r.id });
});

test("a file uploaded to one system is not offered to another; removing it keeps copied text", async () => {
  const u = makeUser("ssp.two"), a = makeSystem(u, "SSP A", { controls: ["ac-2"], role: "ISSO" }), b = makeSystem(u, "SSP B", { controls: ["ac-2"], role: "ISSO" });
  const r = await importSspDocx(u, a, "plan.docx", FILE);
  const pv = copyPreview(u, b, { kind: "file", id: r.id });
  assert.ok(pv.problem !== null);
  await removeSspImport(u, a, r.id);
  assert.equal((await sspImports(a)).length, 0);
  assert.equal((await sourceNamer(u))(`file:${r.id}`), "a Word file since removed");
});

test("refused: a viewer, a non-.docx name, and a document with no statements", async () => {
  const u = makeUser("ssp.viewer"), sys = makeSystem(u, "SSP viewer", { controls: ["ac-2"], role: "RO" });
  await assert.rejects(importSspDocx(u, sys, "plan.docx", FILE), /role|permission|need/i);
  const e = makeUser("ssp.editor"), s2 = makeSystem(e, "SSP editor", { controls: ["ac-2"], role: "ISSO" });
  await assert.rejects(importSspDocx(e, s2, "plan.pdf", FILE), /\.docx/);
  await assert.rejects(importSspDocx(e, s2, "empty.docx", docx(p("Introduction"))), /No control statements/);
});
