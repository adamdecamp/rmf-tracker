// Reading statements out of a Word SSP: the FedRAMP template's sections and "how is it implemented" tables, plain
// narrative sections, SCTM-style tables, and what is left out (summary tables, the copied requirement, tracked deletions).
import { test } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../src/lib/zip.ts";
import { docxBlocks, readSsp, leadControl, rawLabel } from "../src/lib/ssp-docx-core.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const p = (text: string, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
const tbl = (rows: string[][]) => `<w:tbl><w:tblPr/>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr/>${c.split("\n").map((l) => p(l)).join("")}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
const docx = (body: string) => zip([
  { name: "[Content_Types].xml", data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: "word/document.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>` },
]);
const read = (body: string, req: Record<string, string> = {}) => readSsp(docxBlocks(docx(body)), "rev5", (id) => req[id] ?? "");
const byId = (r: ReturnType<typeof readSsp>) => Object.fromEntries(r.found.map((f) => [f.id, f.text]));

test("control names at the start of a line, however written", () => {
  assert.deepEqual(leadControl("AC-2 Account Management", "rev5"), { id: "ac-2", rest: "Account Management" });
  assert.equal(leadControl("AC-02 (01) Automated", "rev5")?.id, "ac-2.1");
  assert.equal(leadControl("ac-2(1): x", "rev5")?.id, "ac-2.1");
  assert.equal(leadControl("AC-2.1 x", "rev5")?.id, "ac-2.1");
  assert.equal(leadControl("SC-7 (5)", "rev4")?.id, "r4_sc-7.5");
  assert.equal(leadControl("ACCESS-2", "rev5"), null);
  assert.equal(leadControl("See AC-2", "rev5"), null, "only at the start");
  assert.equal(leadControl("AC-21", "rev5")?.id, "ac-21");
  assert.equal(rawLabel("r4_ac-2.1"), "AC-2(1)");
});

test("FedRAMP template: only the 'how is it implemented' table is read, part by part", () => {
  const r = read([
    p("AC-2 Account Management (L)(M)(H)", "Heading3"),
    p("The organization: a. Identifies and selects the following types of system accounts..."),
    tbl([["AC-2", "Control Summary Information"], ["Responsible Role: ISSO"], ["Implementation Status (check all that apply):", "☒ Implemented"]]),
    tbl([["AC-2 What is the solution and how is it implemented?"], ["Part a", "Accounts are typed as user, privileged and service."], ["Part b", "Account managers are named in the roster.\nThey review monthly."]]),
    p("AC-2 (1) Automated System Account Management (M)(H)", "Heading3"),
    tbl([["AC-2 (1) What is the solution and how is it implemented?"], ["", "Active Directory automates account management."]]),
  ].join(""));
  const f = byId(r);
  assert.equal(f["ac-2"], "a. Accounts are typed as user, privileged and service.\n\nb. Account managers are named in the roster.\nThey review monthly.");
  assert.equal(f["ac-2.1"], "Active Directory automates account management.");
  assert.ok(r.found.every((x) => x.how === "section"));
});

test("narrative sections: text up to the next control, without the repeated requirement or summary tables", () => {
  const r = read([
    p("Access Control", "Heading1"),
    p("AC-1 Policy and Procedures", "Heading2"),
    p("Develop, document, and disseminate to organization-defined personnel an access control policy."),
    p("The ISSM keeps the access control policy in the policy library and reviews it every year."),
    tbl([["Responsible Role:", "ISSM"]]),
    p("AC-3 Access Enforcement", "Heading2"),
    p("Role-based access is enforced by the application."),
    p("Audit and Accountability", "Heading1"),
    p("This chapter covers logging."),
  ].join(""), { "ac-1": "Develop, document, and disseminate to organization-defined personnel an access control policy" });
  const f = byId(r);
  assert.equal(f["ac-1"], "The ISSM keeps the access control policy in the policy library and reviews it every year.");
  assert.equal(f["ac-3"], "Role-based access is enforced by the application.", "the next top-level heading ends the section");
});

test("SCTM-style tables: a control column and a statement column", () => {
  const r = read(tbl([
    ["Control ID", "Title", "Status", "Implementation Statement"],
    ["AC-2", "Account Management", "Implemented", "Accounts are requested through the service desk."],
    ["AC-2(1)", "Automated", "Planned", ""],
    ["IA-2 (1)", "MFA", "Implemented", "CAC for privileged accounts."],
    ["Notes", "", "", "not a control"],
  ]));
  assert.deepEqual(byId(r), { "ac-2": "Accounts are requested through the service desk.", "ia-2.1": "CAC for privileged accounts." });
  assert.ok(r.found.every((x) => x.how === "table"));
});

test("a control found twice keeps the longer text and is reported", () => {
  const r = read([p("AC-3", "Heading2"), p("Short."), p("AC-3 Access Enforcement", "Heading2"), p("A much longer statement about enforcement.")].join(""));
  assert.equal(byId(r)["ac-3"], "A much longer statement about enforcement.");
  assert.deepEqual(r.duplicates, ["AC-3"]);
});

test("tracked deletions are not read; tabs and breaks become spaces and lines; content controls are opened", () => {
  const body = `<w:p><w:r><w:t>SC-7 Boundary</w:t></w:r></w:p><w:sdt><w:sdtContent><w:p><w:r><w:t>Firewalls</w:t></w:r><w:del><w:r><w:delText>OLD</w:delText></w:r></w:del><w:r><w:tab/><w:t>deny by default.</w:t><w:br/><w:t>Reviewed yearly.</w:t></w:r></w:p></w:sdtContent></w:sdt>`;
  assert.equal(byId(read(body))["sc-7"], "Firewalls deny by default.\nReviewed yearly.");
});

test("not a Word document", () => {
  assert.throws(() => docxBlocks(Buffer.from("hello")), /not a Word document/);
  assert.throws(() => docxBlocks(zip([{ name: "x.txt", data: "x" }])), /not a Word document/);
});

test("FedRAMP template rows with the part and its text in one cell; unfilled parts add nothing", () => {
  const f = byId(read([
    p("AC-1 Policy and Procedures (L)(M)(H)", "Heading2"),
    tbl([["AC-1 What is the solution and how is it implemented?"], ["Part a: The ISSM publishes the policy."], ["Part b:"], ["Part c: Reviewed every year."]]),
    p("AC-1 (1) Additional FedRAMP Requirements and Guidance:"),
    p("Contents"), p("AC-2 Account Management 12", "TOC2"),
    p("AC-2 Account Management", "Heading2"),
    tbl([["AC-2 What is the solution and how is it implemented?"], ["Part a:"], ["Part b:"]]),
  ].join("")));
  assert.deepEqual(f, { "ac-1": "a. The ISSM publishes the policy.\n\nc. Reviewed every year." }, "a line in the text naming a control doesn't start a section where headings are used; an empty template is not a statement");
});

test("RAMP's own SSP read back: the 'Implementation:' label comes off and 'Not documented.' brings nothing in", () => {
  const r = read([
    p("AC-1 Policy and Procedures — Implemented · System-Specific", "Heading3"),
    p("Implementation: Not documented."),
    p("AC-2 Account Management — Implemented · System-Specific", "Heading3"),
    p("Implementation: Accounts are managed in AD by the ISSO."),
    p("AT-1 Policy and Procedures — Planned · System-Specific", "Heading3"),
    p("Implementation: Not documented."),
    p("Responsible: Training lead"),
  ].join(""));
  const f = byId(r);
  assert.equal(f["ac-1"], undefined);
  assert.equal(f["ac-2"], "Accounts are managed in AD by the ISSO.");
  assert.equal(f["at-1"], undefined, "a role line alone is not a statement");
});
