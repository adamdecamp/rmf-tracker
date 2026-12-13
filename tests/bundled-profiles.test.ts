import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { parseProfileRows, KNOWN_FAMILIES, PROFILE_TEXT_MAX } from "../src/lib/profiles-core.ts";
import { parseCsv } from "../src/lib/table-core.ts";

const dir = new URL("../data/profiles/", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8")) as { profiles: { file: string; sha256: string; family: string; edition: string; requirements: number; license_note: string }[] };

test("each bundled profile matches its recorded hash, parses cleanly, and has the published number of requirements", () => {
  assert.equal(manifest.profiles.length, 94);
  for (const p of manifest.profiles) {
    const data = fs.readFileSync(new URL(p.file, dir));
    assert.equal(crypto.createHash("sha256").update(data).digest("hex"), p.sha256, `${p.file} hash`);
    const { reqs, errors } = parseProfileRows(parseCsv(data.toString("utf8")));
    assert.deepEqual(errors, [], p.file);
    assert.equal(reqs.filter((r) => r.kind === "Requirement").length, p.requirements, `${p.file} requirements`);
    assert.ok(p.license_note.length > 20, `${p.file} carries its license`);
    assert.doesNotMatch(data.toString("utf8"), /&(amp|lt|gt|quot|apos|#\d+);/, `${p.file} has no undecoded character entities`);
    const table = parseCsv(data.toString("utf8")), t = table[0].indexOf("Text");
    for (const r of table.slice(1)) assert.ok(String(r[t] ?? "").trim().length <= PROFILE_TEXT_MAX, `${p.file} ${r[0]}: text longer than the import keeps`);
  }
});

test("the bundled CSF 2.0 informative references match their hash: every Subcategory, identifiers only, 800-53 included", () => {
  const refs = (manifest as any).references as { file: string; sha256: string; family: string; edition: string; references: number; sources: number; caveat: string }[];
  assert.equal(refs.length, 5); assert.equal(refs[0].family, "nist-csf");
  const data = fs.readFileSync(new URL(refs[0].file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), refs[0].sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((r) => r[0]);
  assert.equal(rows.length, refs[0].references); assert.equal(new Set(rows.map((r) => r[1])).size, refs[0].sources);
  const csf = new Set(parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-csf-2.0.csv", dir), "utf8"))).reqs.filter((r) => r.kind === "Requirement").map((r) => r.ref));
  assert.equal(new Set(rows.map((r) => r[0])).size, 106);
  assert.ok(rows.every((r) => csf.has(r[0]) && r[2].length > 0 && r[2].length < 200), "every row is a CSF 2.0 Subcategory and a short identifier");
  assert.equal(rows.filter((r) => r[1] === "SP 800-53 Rev 5.2.0").length, 740);
  assert.ok(rows.some((r) => r[1] === "ISO/IEC 27001:2022") && rows.some((r) => r[1] === "PCI DSS") && rows.some((r) => r[1] === "CIS Controls v8.1"));
  assert.match(refs[0].caveat, /not an official NIST publication/);
});

test("known profiles say which edition is bundled, and only those that are", () => {
  const bundled = KNOWN_FAMILIES.filter((k) => k.bundled).map((k) => `${k.family} ${k.bundled}`).sort();
  assert.deepEqual(bundled, manifest.profiles.map((p) => `${p.family} ${p.edition}`).sort());
});

test("DHS 4300A 13.3: the 800-53 families as headings, statements ID'd in order, DHS's text and numbering kept", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dhs-4300a-13.3.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref),
    ["AC", "AT", "AU", "CA", "CM", "CP", "IA", "IR", "MA", "MP", "PT", "PS", "PE", "PL", "PM", "RA", "SA", "SC", "SI", "SR"]);
  assert.ok(r.filter((x) => x.kind === "Requirement").every((x) => /^[A-Z]{2}\.\d+$/.test(x.ref)), "never 800-53 control IDs such as AC-2");
  assert.deepEqual(r.filter((x) => x.parent_ref === "AT" && x.kind === "Domain").map((x) => x.title),
    ["Cybersecurity Awareness and Training Program", "Initial Basic and Annual Refresher Cybersecurity Awareness Training", "Role-based Training", "Privacy", "Rules of Behavior & General Information"]);
  assert.equal(by.get("CA.5")!.title, "Numbered 2) in the directive", "where DHS's numbering restarts, the title says so");
  assert.match(by.get("AC.3")!.text, /phishing-resistant authentication methods for public-facing systems/);
  assert.match(by.get("CP.8")!.text, /^8\. Maintain Vital Records:\n/, "a nested list stays in its statement");
  assert.match(by.get("AT.9")!.text, /refresher training each fiscal year, thereafter\./, "text after an escaped line break in the PDF is kept");
  assert.match(by.get("SR")!.title, /placeholder for policy in development/);
  assert.ok(!r.some((x) => /[\x80-\x9f]|\\/.test(x.text)), "no stray PDF escapes or control characters");
});

test("NIST SP 800-146: its recommendation sections as headings, each bulleted recommendation ID'd in order with NIST's run-in title", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-146.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["3", "5", "6", "7", "9"]);
  assert.deepEqual(r.filter((x) => x.kind === "Domain" && x.parent_ref).map((x) => x.ref), ["3.4", "5.6", "6.6", "7.6", "9.1", "9.2", "9.3", "9.4", "9.5"]);
  const count = (s: string) => r.filter((x) => x.parent_ref === s && x.kind === "Requirement").length;
  assert.deepEqual(["3.4", "5.6", "6.6", "7.6", "9.1", "9.2", "9.3", "9.4", "9.5"].map(count), [6, 4, 8, 6, 9, 6, 7, 2, 6]);
  assert.ok(r.filter((x) => x.kind === "Requirement").every((x) => /^\d\.\d\.\d$/.test(x.ref) && x.title && !/\.$/.test(x.title)));
  assert.equal(by.get("3.4.1")!.title, "Terminology");
  assert.equal(by.get("9.5.6")!.title, "Standard Programming Languages");
  assert.match(by.get("5.6")!.text, /^For Federal information systems .* recommendations for SaaS systems:$/);
  assert.match(by.get("9.1.5")!.text, /\(1\) e-Discovery, such as litigation freezes/, "a line-end hyphen that is part of the word stays");
  assert.match(by.get("9.1.3")!.text, /scope of coverage and applicability\.$/, "footnote 15 and its text are left out");
  assert.match(by.get("9.1.4")!.text, /^Consumers should make sure .* malicious insiders are adequate\.$/);
  assert.match(by.get("9.3.2")!.text, /strong \(FIP 140-2 compliant\)/, "NIST's text as written");
  assert.match(by.get("9.5.1")!.text, /variable response times/, "text across a page break is joined");
  assert.ok(!r.some((x) => /[\x80-\x9f]|\\|CLOUD COMPUTING SYNOPSIS/.test(x.text)), "no PDF escapes, control characters or running headers");
});

test("NIST SP 800-172: the 35 enhanced requirements under their families, NIST's parameters kept, and its SP 800-53 references", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-172.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["3.1", "3.2", "3.4", "3.5", "3.6", "3.9", "3.11", "3.12", "3.13", "3.14"]);
  const req = r.filter((x) => x.kind === "Requirement");
  assert.equal(req.length, 35); assert.ok(req.every((x) => /^3\.\d+\.\de$/.test(x.ref) && x.parent_ref === x.ref.replace(/\.\de$/, "")));
  assert.equal(req[0].ref, "3.1.1e"); assert.equal(req.at(-1)!.ref, "3.14.7e");
  assert.match(r.find((x) => x.ref === "3.9.1e")!.text, /^Conduct \[Assignment: organization-defined enhanced personnel screening\]/);
  const ref = (manifest as any).references.find((x: any) => x.family === "nist-sp800-172");
  const data = fs.readFileSync(new URL(ref.file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), ref.sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((x) => x[0]);
  assert.equal(rows.length, ref.references);
  assert.ok(rows.every((x) => req.some((q) => q.ref === x[0]) && x[1] === "SP 800-53 Rev 5.1.0" && /^[A-Z]{2}-\d+(\(\d+\))?$/.test(x[2])));
  assert.ok(rows.some((x) => x[0] === "3.1.1e" && x[2] === "AC-3(2)"));
});

test("NIST SSDF 1.1: groups and practices as headings, the 42 tasks as requirements, and NIST's references by source", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-218-1.1.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["PO", "PS", "PW", "RV"]);
  assert.equal(r.filter((x) => x.kind === "Domain" && x.parent_ref).length, 19);
  const tasks = r.filter((x) => x.kind === "Requirement");
  assert.equal(tasks.length, 42); assert.equal(tasks[0].ref, "PO.1.1"); assert.equal(tasks.at(-1)!.ref, "RV.3.4");
  assert.ok(tasks.every((t) => t.parent_ref === t.ref.replace(/\.\d+$/, "")));
  assert.ok(!r.some((x) => x.ref === "PW.4.3"), "tasks NIST withdrew in 1.1 aren't there");
  assert.equal(r.find((x) => x.ref === "PO.1")!.title, "Define Security Requirements for Software Development");
  const ref = (manifest as any).references.find((x: any) => x.family === "nist-ssdf");
  const data = fs.readFileSync(new URL(ref.file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), ref.sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((x) => x[0]);
  assert.equal(rows.length, ref.references); assert.equal(new Set(rows.map((x) => x[1])).size, ref.sources);
  assert.ok(rows.every((x) => tasks.some((t) => t.ref === x[0]) && x[2].length > 0 && x[2].length < 300));
  assert.ok(rows.filter((x) => x[1] === ref.sp80053).every((x) => /^[A-Z]{2}-\d+(\(\d+\))?$/.test(x[2])));
  assert.ok(rows.some((x) => x[0] === "PO.1.1" && x[1] === "SP 800-53 Rev 5.1.0" && x[2] === "SA-15"));
});

test("NIST SP 800-137A: the six ISCM steps as headings, 128 elements titled by level, each with NIST's assessment procedure", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-137a.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["1", "2", "3", "4", "5", "6"]);
  const el = r.filter((x) => x.kind === "Requirement");
  assert.equal(el.length, 128);
  assert.deepEqual(["1", "2", "3", "4", "5", "6"].map((s) => el.filter((x) => x.parent_ref === s).length), [24, 43, 32, 10, 9, 10]);
  assert.ok(el.every((x) => /^[1-6]-\d{3}[a-z]?$/.test(x.ref) && x.parent_ref === x.ref[0] && /^Levels? [123]/.test(x.title)));
  assert.equal(el.filter((x) => /critical element/.test(x.title)).length, 36);
  const e = el.find((x) => x.ref === "1-001")!;
  assert.match(e.title, /^Level 1; critical element/);
  assert.match(e.text, /^There is an organization-wide ISCM strategy .*\n\nASSESSMENT OBJECTIVE\nDetermine if:\n1-001\(a\)/s);
  assert.ok(!r.some((x) => /_x000D_|\r/.test(x.text)), "no Excel escapes or carriage returns");
});

test("NIST SP 800-190: six Executive Summary recommendations and the Section 4 countermeasures, NIST's text with its lists", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-190.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["ES", "4", "4.1", "4.2", "4.3", "4.4", "4.5"]);
  const count = (p: string) => r.filter((x) => x.parent_ref === p && x.kind === "Requirement").length;
  assert.deepEqual(["ES", "4.1", "4.2", "4.3", "4.4", "4.5", "4"].map(count), [6, 5, 3, 5, 5, 5, 1]);
  assert.equal(by.get("ES.6")!.title, "Use container-aware runtime defense tools.");
  assert.equal(by.get("4.1.5")!.title, "Use of untrusted images");
  assert.match(by.get("4.1.5")!.text, /\n• Discrete identification of each image by cryptographic signature, using a NIST-validated implementation;\n/, "a bulleted item, its footnote mark left out");
  assert.match(by.get("4.6")!.text, /\n1\. Measure firmware, software, and configuration data/);
  assert.match(by.get("4.1.4")!.text, /contained in validated cryptographic modules\.$/, "text across a footnote is joined");
  assert.ok(!r.some((x) => /For more information on NIST-validated|NIST SP 800-190 APPLICATION|[\x80-\x9f]/.test(x.text)), "no footnote text, running headers or escapes");
});

test("NIST SP 800-210: guidance sections under the IaaS, PaaS and SaaS chapters, chapter 6 as one, and NIST's Rev. 4 AC mapping", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-210.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["3", "4", "5"]);
  const req = r.filter((x) => x.kind === "Requirement");
  assert.deepEqual(req.map((x) => x.ref), ["3.1", "3.2", "3.3", "3.4", "3.5", "4.1", "4.2", "4.3", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "6"]);
  assert.equal(by.get("5.1")!.title, "Guidance for Data Owner’s Control");
  assert.match(by.get("3.3")!.text, /^VMs that are created by different end users .* of shared clipboards\.\nIsolation between VMs/s, "headings and paragraphs found on the page NIST tagged as one");
  assert.match(by.get("3.4")!.text, /network controller for constructing network bridges/, "a character from a composite font is read");
  assert.match(by.get("3.2")!.text, /guest operating systems \(OSs\), creates new guest OS images/, "footnote mark and text left out");
  assert.ok(!r.some((x) => /Security impact level etc\.|Table \d:|NIST SP 800-210 GENERAL/.test(x.text)), "no policy-rule tables, captions or running headers");
  const ref = (manifest as any).references.find((x: any) => x.family === "nist-sp800-210");
  const data = fs.readFileSync(new URL(ref.file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), ref.sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((x) => x[0]);
  assert.equal(rows.length, ref.references);
  assert.ok(rows.every((x) => by.get(x[0])?.title.startsWith("Guidance") && x[1] === "SP 800-53 Rev 4" && /^AC-\d+$/.test(x[2])));
  assert.deepEqual(rows.filter((x) => x[0] === "3.1").map((x) => x[2]), ["AC-1", "AC-3", "AC-4", "AC-5", "AC-10", "AC-17", "AC-21", "AC-22"], "a wrapped cell (AC- / 21) is read whole");
});

test("NIST SP 800-172A: an assessment procedure for each SP 800-172 requirement, under the same families and IDs", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-172a.csv", dir), "utf8"))).reqs;
  const p172 = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-172.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.map((x) => [x.ref, x.parent_ref, x.kind]), p172.map((x) => [x.ref, x.parent_ref, x.kind]), "same families and IDs, in order");
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(by.get("3.1.1e")!.text, "Employ dual authorization to execute critical or sensitive system and organizational operations.\n\nDetermine if:\n3.1.1e[a] Critical or sensitive system and organizational operations for which dual authorization is to be enforced are identified.\n3.1.1e[b] Dual authorization is employed to execute critical or sensitive system and organizational operations.\n\nExamine: [SELECT FROM: List of critical or sensitive system and organizational operations; access control policy; dual authorization policy; procedures addressing access enforcement and dual authorization; security plan; configuration management plan; system design documentation; system configuration settings and associated documentation; list of privilege access authorizations; commands requiring dual authorization; list of actions requiring dual authorization; system audit records; list of approved authorizations (user privileges); system generated list of dual authorization credentials or rules; logs or records of deletion or destruction of backup information; list of system media requiring dual authorization for sanitization; authorization records; media sanitization records; audit records; other relevant documents or records].\nInterview: [SELECT FROM: System and network administrators; system developers; organizational personnel responsible for access enforcement, system backup, dual authorization enforcement for implementing system changes, system media sanitization, audit and accountability, and information security].\nTest: [SELECT FROM: Mechanisms implementing the enforcement of dual authorization].");
  assert.match(by.get("3.1.2e")!.text, /\nTest: \[SELECT FROM: Mechanisms implementing restrictions on the use of non-organizationally owned/, "a method after a page break");
  assert.match(by.get("3.2.1e")!.text, /\n3\.2\.1e\[d\] Awareness training is updated <3\.2\.1e_ODP\[2\]: frequency> or when/, "an objective around the 3.3 heading the PDF draws mid-procedure");
  assert.match(by.get("3.1.3e")!.text, /\n3\.1\.3e_ODP\[1\] Secure information transfer solutions are defined\.\n/);
  assert.equal(r.filter((x) => x.kind === "Requirement").reduce((n, x) => n + (x.text.match(/^3\.\d+\.\d+e(_ODP)?\[\w+\] /gm) ?? []).length, 0), 141);
  assert.ok(r.filter((x) => x.kind === "Requirement").every((x) => /\n\nDetermine if:\n/.test(x.text) && /\nExamine: \[/.test(x.text)));
  assert.ok(!r.some((x) => /There are no enhanced|NIST SP 800-172A|ASSESSING ENHANCED/.test(x.text)), "no empty-family notes or running headers");
});

test("NIST SP 800-161 Rev. 1: Appendix A.2 by 800-53 family, 800-53 IDs and names, Table 6's marks, and a reference per 800-53 control", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-sp800-161r1.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["AC", "AT", "AU", "CA", "CM", "CP", "IA", "IR", "MA", "MP", "PE", "PL", "PM", "PS", "PT", "RA", "SA", "SC", "SI", "SR"]);
  assert.equal(by.get("PT")!.title, "Personally Identifiable Information Processing and Transparency", "a wrapped family heading");
  const req = r.filter((x) => x.kind === "Requirement");
  assert.equal(req.length, 307);
  assert.ok(req.every((x) => by.get(x.parent_ref!)?.kind === "Domain" && x.ref.startsWith(x.parent_ref!)));
  assert.equal(by.get("AT-1")!.title, "Policy and Procedures");
  assert.match(by.get("AT-1")!.text, /^Enterprises should designate a specific official .*\nC-SCRM training procedures should address:\na\. Roles throughout/s);
  assert.match(by.get("AT-1")!.text, /\n\nLevel\(s\): 1, 2\nC-SCRM baseline: yes\nFlow-down control: no$/);
  assert.match(by.get("AT")!.text, /control of \[FIPS200\] to include C-SCRM\./, "a citation tagged apart from its sentence is put back in place");
  assert.equal(by.get("IA-1")!.title, "Policy and Procedures", "a heading drawn out of order (IA- / 1) is read");
  assert.match(by.get("AT-2(6)")!.text, /Level\(s\): 2/, "a level line after the last enhancement covers the control's enhancements");
  assert.equal(by.get("CA-2(2)")!.title, "Control Assessments | Specialized Assessments");
  assert.match(by.get("CA-2(2)")!.text, /NIST's Appendix A numbers this control enhancement CA-2\(3\)\.$/, "renumbered to 800-53's ID");
  assert.ok(!by.has("CA-2(4)"));
  assert.match(by.get("SR-13")!.text, /^Control:\na\. Develop, document, and maintain an inventory of suppliers/, "NIST's own control keeps its statement");
  assert.equal(by.get("IR-1(1)")!.title, "Policy and Procedures | C-SCRM Incident Information Sharing");
  assert.match(by.get("SA-11(2)")!.text, /C-SCRM baseline: no/);
  assert.ok(!r.some((x) => /NIST SP 800-161r1-upd1|Supplemental C-SCRM Guidance|Control Enhancements?(\(s\))?:|[\x80-\x9f]/.test(x.text)), "no running headers, labels or escapes");
  const ref = (manifest as any).references.find((x: any) => x.family === "nist-sp800-161");
  const data = fs.readFileSync(new URL(ref.file, dir));
  assert.equal(crypto.createHash("sha256").update(data).digest("hex"), ref.sha256);
  const rows = parseCsv(data.toString("utf8")).slice(1).filter((x) => x[0]);
  assert.equal(rows.length, ref.references);
  assert.ok(rows.every((x) => x[0] === x[2] && x[1] === "SP 800-53 Rev 5.2.0" && by.get(x[0])?.kind === "Requirement"));
  assert.ok(!rows.some((x) => ["MA-8", "SR-13", "AT-3(6)", "CM-8(10)", "IR-1(1)"].includes(x[0])), "NIST's own controls aren't 800-53's");
});

test("DOE C2M2 2.1: 10 domains, their objectives, and 356 practices titled by MIL", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("doe-c2m2-2.1.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => x.kind === "Domain" && !x.parent_ref).map((x) => x.ref), ["ASSET", "THREAT", "RISK", "ACCESS", "SITUATION", "RESPONSE", "THIRD-PARTIES", "WORKFORCE", "ARCHITECTURE", "PROGRAM"]);
  assert.equal(by.get("ASSET")!.title, "Asset, Change, and Configuration Management");
  assert.match(by.get("ASSET")!.text, /^Manage the organization’s IT and OT assets, including both hardware and software/);
  assert.equal(r.filter((x) => x.kind === "Domain" && x.parent_ref).length, 43);
  const p = r.filter((x) => x.kind === "Requirement");
  assert.equal(p.length, 356);
  assert.deepEqual(["MIL1", "MIL2", "MIL3"].map((m) => p.filter((x) => x.title === m).length), [56, 179, 121]);
  assert.ok(p.every((x) => x.ref.startsWith(x.parent_ref) && by.get(x.parent_ref)?.kind === "Domain"));
  assert.equal(by.get("ASSET-1a")!.text, "IT and OT assets that are important to the delivery of the function are inventoried, at least in an ad hoc manner");
  assert.equal(by.get("THREAT-3")!.title, "Management Activities for the THREAT domain", "an objective heading with no full stop");
  assert.equal(by.get("THREAT-3a")!.title, "MIL2");
  assert.equal(by.get("RESPONSE-1b")!.title, "MIL2", "a level printed as MIL 2");
});

test("DOE O 205.1D: Section 4 by CSF function, the CRD and Attachments 2 to 4, numbered as in the Order", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("doe-o205-1d.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["4", "CRD", "VDP", "NSS", "PED"]);
  assert.deepEqual(r.filter((x) => x.parent_ref === "4").map((x) => x.title), ["Govern", "Identify", "Protect", "Detect", "Respond", "Recover"]);
  assert.deepEqual(r.filter((x) => x.parent_ref === "CRD 1").map((x) => x.title), ["Govern", "Identify", "Protect", "Detect", "Respond", "Recover"]);
  const req = r.filter((x) => x.kind === "Requirement");
  assert.equal(req.length, 158);
  assert.deepEqual(["4.", "CRD ", "VDP ", "NSS ", "PED "].map((p) => req.filter((x) => x.ref.startsWith(p)).length), [91, 24, 21, 19, 3]);
  assert.ok(req.every((x) => by.get(x.parent_ref)?.kind === "Domain"));
  assert.equal(by.get("4.b(1)")!.title, "Asset Management");
  assert.equal(by.get("4.b(1)(a)")!.title, "Endpoints");
  assert.match(by.get("4.b(1)(a)")!.text, /^1 Ongoing, reliable, and accurate asset inventories must be created/);
  assert.match(by.get("4.b(1)(d)")!.text, /\na Inventories\.\ni\. FISMA Systems and status\./, "sub-items one per line with the Order's markers");
  assert.match(by.get("CRD 1.a(4)")!.text, /^Management and Operating \(M&O\) must appoint an Information Systems Security Officers \(ISSO\)/);
  assert.equal(by.get("PED 1.a(3)")!.parent_ref, "PED 1.a", "Attachment 4 numbers from (3), as the Order does");
  assert.ok(r.every((x) => !/4-30-2024|Page \d+-\d+/.test(x.text)), "no running headers");
});

test("NNSA SD 205.1: Section 5, the CRD and Attachments D and E, numbered as in the directive", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nnsa-sd205-1.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["5", "CRD", "ATD", "ATE"]);
  const req = r.filter((x) => x.kind === "Requirement");
  assert.equal(req.length, 94);
  assert.deepEqual(["5.", "CRD ", "ATD ", "ATE "].map((p) => req.filter((x) => x.ref.startsWith(p)).length), [34, 35, 17, 8]);
  assert.ok(req.every((x) => by.get(x.parent_ref)?.kind === "Domain"));
  assert.match(by.get("5.a(1)")!.text, /^Applies and implements a multi-tiered cybersecurity RMF/);
  assert.match(by.get("5.a(1)")!.text, /\n\(f\) Applies federally approved configuration baselines[^\n]*\ni\. Specialized systems will be addressed by the element AO\./, "roman items under a lettered item");
  assert.equal(by.get("5.h(a)")!.text, "The NNSA Management Council will govern the CSP.", "5.h goes straight to (a)");
  assert.match(by.get("5.g(3)")!.text, /core documents in support[\s\S]*\nNote: Sites may incorporate/, "the footnote as a note");
  assert.equal(by.get("CRD 8.a")!.title, "Senior Site Contractor Manager");
  assert.equal(by.get("ATD 4")!.title, "Cybersecurity Alerts");
  assert.ok(r.every((x) => !/7-6-17|AT[A-F]-\d/.test(x.text)), "no running headers");
});

test("NIST AI RMF 1.0: the Core's four functions, 19 categories and 72 subcategories under NIST's IDs", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-ai-rmf-1.0.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["GOVERN", "MAP", "MEASURE", "MANAGE"]);
  const req = r.filter((x) => x.kind === "Requirement");
  assert.equal(req.length, 72);
  assert.deepEqual(["GOVERN ", "MAP ", "MEASURE ", "MANAGE "].map((p) => [r.filter((x) => x.kind === "Domain" && x.ref.startsWith(p)).length, req.filter((x) => x.ref.startsWith(p)).length]), [[6, 19], [5, 18], [4, 22], [4, 13]]);
  assert.ok(req.every((x) => by.get(x.parent_ref)?.kind === "Domain"));
  assert.equal(by.get("GOVERN 1.2")!.text, "The characteristics of trustworthy AI are integrated into organizational policies, processes, procedures, and practices.", "a word split at a line end is joined");
  assert.match(by.get("MEASURE 4.3")!.text, /field data about context-relevant risks/, "a compound split at its hyphen keeps it");
  assert.match(by.get("MANAGE 1")!.text, /^AI risks based on assessments and other analytical output from the MAP and MEASURE functions are prioritized/);
  assert.ok(r.every((x) => !/Continued on next page|NIST AI 100-1|Page \d+/.test(x.text)), "no running headers or footers");
});

test("HIPAA Security Rule: 45 CFR 164.302 to 164.316 under their CFR citations, with each specification's marking", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("hipaa-security-rule.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["164.302", "164.306", "164.308", "164.310", "164.312", "164.314", "164.316"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 89);
  assert.deepEqual([by.get("164.308(a)(1)(ii)(A)")!.title, by.get("164.308(a)(1)(ii)(A)")!.parent_ref], ["Risk analysis (Required)", "164.308(a)(1)(ii)"]);
  assert.equal(by.get("164.312(a)(2)(iii)")!.title, "Automatic logoff (Addressable)");
  assert.equal(by.get("164.308(a)(1)(i)")!.text, "Implement policies and procedures to prevent, detect, contain, and correct security violations.");
  // "(b)(1) Standard: Documentation. (i) Maintain …" and "Implementation specifications (Required)—(i) …" open sub-paragraphs mid-line.
  assert.equal(by.get("164.316(b)(1)")!.title, "Standard: Documentation");
  assert.match(by.get("164.316(b)(1)(i)")!.text, /^Maintain the policies and procedures/);
  assert.equal(by.get("164.314(a)(2)(i)")!.title, "Business associate contracts");
  assert.equal(by.get("164.314(a)(2)(i)(C)")!.kind, "Requirement");
  assert.ok(!by.has("164.304") && !by.has("164.318"), "definitions and compliance dates are left out");
});

test("CUI Program: 32 CFR Part 2002 by subpart, under CFR citations, without the definitions", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("cui-32cfr2002.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => [x.ref, x.title]), [["Subpart A", "General Information"], ["Subpart B", "Key Elements of the CUI Program"], ["Subpart C", "CUI Program Management"]]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 244);
  assert.equal(by.get("2002.14")!.parent_ref, "Subpart B");
  assert.equal(by.get("2002.16(a)(6)")!.title, "Agreement content");
  // "(i) Packages and parcels containing CUI. (1) …" follows "(h)(4)": a lettered paragraph, not (h)(4)(i).
  assert.deepEqual([by.get("2002.20(i)")!.title, by.get("2002.20(i)(1)")!.parent_ref], ["Packages and parcels containing CUI", "2002.20(i)"]);
  assert.ok(!by.has("2002.4") && !by.has("2002.4(a)"), "definitions are left out");
});

test("NISPOM: 32 CFR 117.1 to 117.24 under CFR citations, without the definitions, tables kept as text", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nispom-32cfr117.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 23);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 1101);
  assert.ok(!by.has("117.3"), "definitions are left out");
  assert.equal(by.get("117.18")!.title, "Information system security");
  assert.equal(by.get("117.8(c)(1)")!.title, "Adverse information");
  // (h) has sub-paragraphs (i) and (ii) with no (1); the (i) after them is the next lettered paragraph.
  assert.deepEqual([by.get("117.9(h)(ii)")!.parent_ref, by.get("117.9(i)")!.title], ["117.9(h)", "Multiple facility organizations"]);
  assert.match(by.get("117.9(g)(4)")!.text, /\nTable 1 to Paragraph \(g\)\(4\) Temporary Exclusion Resolutions\nType of affirmation \| /);
});

test("DFARS 252.204-7012: the clause's paragraphs (a) to (m) under their citations", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dfars-252.204-7012.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual([r[0].ref, r[0].title], ["252.204-7012", "Safeguarding Covered Defense Information and Cyber Incident Reporting"]);
  assert.deepEqual(r.filter((x) => x.parent_ref === "252.204-7012").map((x) => x.ref.slice(12)), [..."abcdefghijklm"].map((c) => `(${c})`));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 30);
  assert.equal(by.get("252.204-7012(c)(1)(ii)")!.text, "Rapidly report cyber incidents to DoD at https://dibnet.dod.mil.");
  assert.ok(r.every((x) => !/End of clause/.test(x.text)));
});

test("FTC Safeguards Rule: 16 CFR 314.1 and 314.3 to 314.6, with the program elements (a) to (j)", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("glba-ftc-safeguards-16cfr314.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["314.1", "314.3", "314.4", "314.5", "314.6"]);
  assert.deepEqual(r.filter((x) => x.parent_ref === "314.4").map((x) => x.ref), [..."abcdefghij"].map((c) => `314.4(${c})`));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 52);
  assert.match(r.find((x) => x.ref === "314.4(a)")!.text, /^Designate a qualified individual/);
});

test("Section 508: 508 Chapters 1 and 2 and Chapters 3 to 7 under the Standards' own numbers", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("section-508.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["508 Chapter 1", "508 Chapter 2", "Chapter 3", "Chapter 4", "Chapter 5", "Chapter 6", "Chapter 7"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 143);
  assert.deepEqual([by.get("502.3.1")!.title, by.get("502.3.1")!.parent_ref, by.get("502.3")!.kind], ["Object Information", "502.3", "Domain"]);
  assert.match(by.get("E205.4")!.text, /^Electronic content shall conform to Level A and Level AA Success Criteria/);
  assert.ok(!by.has("E103"), "definitions are left out");
  assert.ok(r.every((x) => !/^C\d{3}/.test(x.ref)), "the Section 255 guidelines are left out");
});

test("IRS Publication 1075: Section 4's 20 families, 186 controls and 190 enhancements under the IRS's designations", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("irs-pub1075.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 20);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 376);
  assert.equal(r.filter((x) => / CE-\d+$/.test(x.ref)).length, 190);
  assert.deepEqual([by.get("4.15")!.title, by.get("SC-21")!.parent_ref], ["Personally Identifiable Information Processing and Transparency", "4.18"]);
  assert.deepEqual([by.get("AC-2 CE-1")!.title, by.get("AC-2 CE-1")!.parent_ref], ["Automated System Account Management", "AC-2"]);
  assert.match(by.get("AC-2")!.text, /\nh\. Notify account managers and designated agency official within:\n1\. 24 hours when accounts are no longer required;/);
  assert.match(by.get("AC-6")!.text, /\n\(IRS-Defined\): Prohibit accounts with administrative privileges/);
  assert.ok(r.every((x) => !/Control Enhancements|\f/.test(x.text)));
});

test("EU GDPR: chapters, sections and articles 1 to 99 without Article 4, paragraphs numbered as in the Regulation", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("eu-gdpr.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 11);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 388);
  assert.deepEqual([by.get("Article 32")!.title, by.get("Article 32")!.parent_ref, by.get("Chapter IV Section 2")!.title], ["Security of processing", "Chapter IV Section 2", "Security of personal data"]);
  assert.match(by.get("Article 5(1)")!.text, /^Personal data shall be:\n\(a\) processed lawfully, fairly and in a transparent manner/);
  assert.equal(by.get("Article 99(2)")!.text, "It shall apply from 25 May 2018.");
  assert.ok(!by.has("Article 4"), "definitions are left out");
});

test("EU NIS2: Chapters I to IX and articles 1 to 46 without Article 6", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("eu-nis2.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 9);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 198);
  assert.equal(by.get("Article 21")!.title, "Cybersecurity risk-management measures");
  assert.match(by.get("Article 21(2)")!.text, /\n\(a\) policies on risk analysis and information system security;/);
  assert.ok(!by.has("Article 6"), "definitions are left out");
});

test("EU DORA: Chapters I to IX and articles 1 to 64 without Article 3", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("eu-dora.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 9);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 266);
  assert.equal(by.get("Article 6")!.title, "ICT risk management framework");
  assert.match(by.get("Article 6(1)")!.text, /^Financial entities shall have a sound, comprehensive and well-documented ICT risk management framework/);
  assert.match(by.get("Article 64")!.text, /It shall apply from 17 January 2025\.$/);
  assert.ok(!by.has("Article 3"), "definitions are left out");
});

test("12 FAM 600: subchapters 610 to 650 and 670 under FAM citations", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dos-12fam600.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["12 FAM 610", "12 FAM 620", "12 FAM 630", "12 FAM 640", "12 FAM 650", "12 FAM 670"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 169);
  assert.deepEqual([by.get("12 FAM 632.1-4(B)")!.title, by.get("12 FAM 632.1-4(B)")!.parent_ref], ["Password Controls", "12 FAM 632.1-4"]);
  assert.match(by.get("12 FAM 632.1-4(B)")!.text, /^a\. System managers must initially assign each new user a unique user ID/);
  assert.equal(by.get("12 FAM 613.6")!.title, "Regional and Post Security Officers", "a number split across tags is joined");
  assert.ok(!by.has("12 FAM 615") && r.every((x) => !/^\(CT:/.test(x.text) && !/UNCLASSIFIED \(U\)/.test(x.text)));
});

test("AR 25-2: Chapters 1 to 6, paragraphs and lettered subparagraphs as the regulation numbers them", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("army-ar25-2.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), [1, 2, 3, 4, 5, 6].map((n) => `Chapter ${n}`));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 345);
  assert.deepEqual([by.get("2–1c")!.parent_ref, by.get("2–1")!.kind], ["2–1", "Domain"]);
  assert.match(by.get("2–1c")!.text, /^Ensure that all personnel—\n\(1\) Are appropriately cleared/);
  assert.match(by.get("2–2")!.text, /In addition to the responsibilities in paragraph 2 – 1, the ASA \(ALT\) will/, "a link rejoins its paragraph");
  assert.ok(r.every((x) => !/\b(accord-ance|sys-tem)\b/.test(x.text)), "words split at line ends are rejoined");
});

test("VA Directive 6500: Sections B and C numbered as the directive numbers them", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("va-6500.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["B", "C"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 340);
  assert.deepEqual(["B.5", "B.6", "B.7", "B.8", "B.9", "B.10"].map((id) => by.get(id)!.title), ["Govern Function", "Identify Function", "Protect Function", "Detect Function", "Respond Function", "Recover Function"]);
  assert.equal(by.get("B.5.a.i")!.parent_ref, "B.5.a");
  assert.match(by.get("B.5.a.iv")!.text, /to be met:\nA\. Information resources are trustworthy;\nB\. /);
  assert.equal(by.get("C.4.aa")!.parent_ref, "C.4", "lists past z run aa, ab …");
});

test("NPR 2810.1F: Chapters 1 to 6, numbered paragraphs as requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nasa-npr2810-1f.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Introduction", "Identify Function", "Protect Function", "Detect Function", "Respond Function", "Recover Function"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 178);
  assert.deepEqual([by.get("2.1")!.parent_ref, by.get("2.1.2.1")!.parent_ref, by.get("2.1.2")!.title], ["Chapter 2", "2.1.2", "Asset Management"]);
  assert.match(by.get("2.1.2.2")!.text, /^An ISO shall:\na\. Ensure that information system components/);
  assert.equal(by.get("3.4.9")!.kind, "Requirement");
});

test("CMS IS2P2: policy statements under CMS's own IDs", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("cms-is2p2.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 27);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 264);
  assert.deepEqual([by.get("AC-1.1")!.parent_ref, by.get("AC-1")!.parent_ref, by.get("AC")!.title], ["AC-1", "AC", "Access Control (AC)"]);
  assert.match(by.get("CP-1.3.2")!.text, /^Alternate storage sites:\nBe separated/, "an ID run into a list item starts its statement");
  assert.equal(by.get("PT-1-1-1")!.parent_ref, "PT-1-1", "IDs kept as written");
});

test("EO 14028: sections and paragraphs numbered as in the order", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("eo-14028.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), [1, 2, 3, 4, 5, 6, 7, 8, 9, 11].map((n) => `Sec. ${n}`));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 132);
  assert.equal(by.get("Sec. 1")!.kind, "Requirement");
  assert.deepEqual([by.get("Sec. 5(i)(ii)")!.parent_ref, by.get("Sec. 5(j)")!.parent_ref], ["Sec. 5(i)", "Sec. 5"], "(i) the letter and (i) the numeral are told apart");
  assert.equal(by.get("Sec. 4(e)(i)(A)")!.parent_ref, "Sec. 4(e)(i)");
});

test("OMB M-22-09: Section III's pillars, Actions and discussion", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("omb-m-22-09.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.filter((x) => x.parent_ref === "III").map((x) => x.title), ["Identity", "Devices", "Networks", "Applications and Workloads", "Data", "OMB Policy Alignment"]);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 43);
  assert.match(by.get("III.A Action 2")!.text, /^Agencies must use strong MFA throughout their enterprise\.\n• MFA must be enforced at the application layer/);
  assert.deepEqual([by.get("III.B.1")!.title, by.get("III.B.1")!.parent_ref], ["Inventorying assets", "III.B"]);
  assert.ok(r.every((x) => !/[a-z][.,]\d/.test(x.text)), "footnote marks are left out");
});

test("OMB A-130: the circular and its appendixes, numbered as in the circular", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("omb-a-130.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 372);
  assert.deepEqual([by.get("5.a.1")!.title, by.get("5.a.1.a.i")!.parent_ref, by.get("5.i")!.title], ["Strategic Planning", "5.a.1.a", "Leveraging the Evolving Internet"]);
  assert.match(by.get("5.a.1.a.i")!.text, /^Maintain an inventory of the agency’s major information systems, information holdings/, "footnote marks are left out");
  assert.deepEqual([by.get("Appendix I 4.e")!.parent_ref, by.get("Appendix II 3.a")!.parent_ref], ["Appendix I 4", "Appendix II 3"]);
  assert.ok(!by.has("10"), "definitions are left out");
});

test("HUD 2400.25 Rev. 5.0: Section 6's control families and their numbered statements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("hud-2400-25-rev5.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => !x.parent_ref).length, 20);
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 100);
  assert.equal(by.get("Access Control Family 1)")!.parent_ref, "Access Control Family");
  assert.match(by.get("System and Services Acquisition Control Family 4)")!.text, /restrictions\.\n4\) Ensure that third-party providers/, "the repeated 4) stays with the first");
});

test("GSA CIO 2100.1R: the Order's Sections 1 to 3 and the handbook's Sections 4 to 9", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("gsa-cio-2100-1r.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 595);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "Handbook 4", "Handbook 5", "Handbook 6", "Handbook 7", "Handbook 8", "Handbook 9"]);
  assert.equal(by.get("1.6"), undefined, "Definitions are left out");
  assert.equal(by.get("Handbook 5.1.g.(4).(a)")!.parent_ref, "Handbook 5.1.g.(4)");
  assert.equal(by.get("Handbook 4.6")!.title, "Senior Agency Official (SAO) for Controlled Unclassified Information (CUI)");
});

test("EPA CIO 2150.6: one requirement per numbered section, without Definitions", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("epa-cio-2150-6.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "7", "9", "10", "11"]);
  const policy = r.find((x) => x.ref === "5")!;
  assert.equal(policy.title, "POLICY");
  assert.match(policy.text, /\n• Defined roles and responsibilities/);
  assert.match(policy.text, /\no risks are mitigated before substantial damage is done;/);
});

test("DOI 375 DM 19: paragraphs 19.1 to 19.8 in the manual's numbering", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("doi-375-dm-19.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 30);
  assert.equal(r.filter((x) => !x.parent_ref).length, 8);
  assert.equal(by.get("19.5 A(2)(a)")!.parent_ref, "19.5 A(2)");
  assert.equal(by.get("19.5 A")!.title, "Chief Information Officer (CIO)");
  assert.equal(by.get("19.8 B")!.title, "");
});

test("NRC MD 12.5: the directive's Sections I to IX and the handbook's Sections I to XI", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nrc-md-12-5.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 658);
  assert.equal(r.filter((x) => !x.parent_ref).length, 20);
  assert.equal(by.get("III.A")!.title, "Executive Director for Operations (EDO)");
  assert.equal(by.get("DH I.A.1(c)(i)")!.parent_ref, "DH I.A.1(c)");
  assert.equal(by.get("DH II.B.1(i)")!.parent_ref, "DH II.B.1", "(i) after (h) is a letter");
  assert.equal(by.get("X"), undefined, "References are left out");
});

test("DOJ Order 0904: Sections I to III in the Order's numbering", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("doj-order-0904.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 205);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["I", "II", "III"]);
  assert.equal(by.get("II.A.1")!.title, "Access Control");
  assert.deepEqual(r.filter((x) => x.parent_ref === "II.A.1").map((x) => x.ref), ["II.A.1.i", "II.A.1.ii", "II.A.1.iii", "II.A.1.iv"]);
  assert.match(by.get("II.A.1")!.text, /\ni\. Internal access\n/, "the second list stays in the text");
  assert.doesNotMatch(by.get("I")!.text, /FISMA\.4/, "footnote numbers are left out");
});

test("CSfC MA CP 2.8.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-ma-cp-2-8.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 415);
  assert.equal(r.filter((x) => !x.parent_ref).length, 24);
  assert.equal(by.get("MA-PS-1")!.parent_ref, "PS");
  assert.equal(by.get("PS")!.title, "Product Selection Requirements");
  assert.equal(by.get("MA-RD-13")!.text, "The RD must be administered using HTTPS.\nCapabilities: VE, TE, HI\nThreshold/Objective: T=O\nAlternative: MA-RD-31 or MA-RD-32");
  assert.equal(by.get("MA-TE-1")!.text, "TLS Components must use TLS 1.2 or later.\nCapabilities: T\nThreshold/Objective: T\nAlternative: MA-TE-11");
});

test("CSfC DAR CP 5.1.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-dar-cp-5-1.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 165);
  assert.equal(r.filter((x) => !x.parent_ref).length, 16);
  assert.equal(by.get("DAR-PS-1")!.parent_ref, "PS");
  assert.equal(by.get("CR")!.title, "Configuration Requirements for All DAR Components");
  assert.equal(by.get("DAR-CR-11")!.text, "Users must be restricted to designated user folders.\nSolution Designs: SF, HF\nUse Case: EM, GA, LF, RM, UO\nThreshold/Objective: T=O");
  assert.match(by.get("DAR-EU-6")!.text, /following:\n• Consent to monitoring\n• Operational Security \(OPSEC\) guidance\n/);
  assert.match(by.get("DAR-FE-3")!.text, /\nThreshold\/Objective: T\nAlternative: DAR-FE-4$/);
  assert.equal(by.get("DAR-PE-2")!.text, "The PE must use CBC for data encryption.\nSolution Designs: PF\nUse Case: GA, LF\nThreshold/Objective: T\nAlternative: DAR-PE-3", "a one-code column read apart from the description");
  assert.match(by.get("DAR-PS-5")!.text, /\nThreshold\/Objective: O\nAlternative: Optional$/);
});

test("CSfC KM Annex 3.0.0: requirement tables by ID prefix, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-km-annex-3-0.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 117);
  assert.equal(r.filter((x) => !x.parent_ref).length, 11);
  assert.deepEqual([by.get("KM-1")!.parent_ref, by.get("KM")!.title], ["KM", "PKI General Requirements"]);
  assert.equal(by.get("MA-KM-1")!.text, "Wireless Passwords used must be 256 bits.\nThreshold/Objective: T=O");
  assert.equal(by.get("KM-4")!.text, "Locally-run Inner CAs must be physically separate from locally-run Outer CAs.\nThreshold/Objective: T=O\nCA Type: Locally-run, NPE OLT");
  assert.match(by.get("KM-RK-3")!.text, /\nThreshold\/Objective: T\nAlternative: KM-RK-4 KM-RK-5\nCA Type: All$/);
  assert.equal(by.get("KM-CI-23")!.text, "Requirement replaced by EG-KM-1.");
  assert.match(by.get("KM-25")!.text, /^The AO and Information Owner must determine whether long-life/, "footnote mark 2 left out");
});

test("CSfC Symmetric KM Annex 3.0.0: requirement tables by ID prefix, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-skm-annex-3-0.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 51);
  assert.equal(r.filter((x) => !x.parent_ref).length, 8);
  assert.equal(by.get("PSK-U")!.title, "PSK Usage Requirements for CSfC Solutions");
  assert.equal(by.get("PSK-U-2")!.text, "PSKs must be stored within a CSfC component in encrypted form.\nAdditional Implementation Requirements: CSfC security devices using PSKs are to be chosen from the CSfC Component’s List. Approved devices incorporate acceptable protection of PSKs within those devices by storing the PSKs in encrypted form.\nThreshold/Objective: T=O");
  assert.match(by.get("PSK-GD-1")!.text, /performed by an NSA-approved Key Generation Solution \(KGS\) that uses a FIPS 140-2\/3 validated or NSA approved Random Number Generator/, "footnote marks left out");
  assert.equal(by.get("PSK-KA-1")!.parent_ref, "PSK-KA", "an ID set over two lines (PSK-KA- / 1)");
});

test("CSfC CM Annex 2.0.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-cm-annex-2-0.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 253);
  assert.equal(r.filter((x) => !x.parent_ref).length, 18);
  assert.deepEqual([by.get("CM-MP-3")!.parent_ref, by.get("MP")!.title], ["MP", "Monitoring Point Requirements"], "an ID printed over three lines");
  assert.equal(by.get("CM-MP1-1")!.text, "The monitoring capability must log all traffic outside expected traffic of the Outer Encryption Component (i.e., non-UDP 4500 or UDP 500 for Internet Key Exchange/IPsec, or MACsec tunnel).\nCapability Package: MA, MSC\nThreshold/Objective: T=O");
  assert.match(by.get("CM-LN-18")!.text, /\nThreshold\/Objective: T\nAlternative: CM-LN-19$/);
  assert.equal(by.get("CM-CD-6")!.parent_ref, "CD", "Table 23's restated requirements are left out");
});

test("CSfC WIDS/WIPS Annex 2.0.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-wids-annex-2-0.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 111);
  assert.equal(r.filter((x) => !x.parent_ref).length, 9);
  assert.equal(by.get("WIDS-GR-1")!.text, "A WIDS must be in place to monitor long-term (over 3 months) static CSfC Solution which uses a WLAN Access System IAW the Campus WLAN CP.\nThreshold/Objective: T=O");
  assert.deepEqual([by.get("WIDS-EU-7")!.parent_ref, by.get("WIDS-EU-7")!.text], ["ED", "Withdrawn"], "printed EU, under ED");
  assert.equal(by.get("CL")!.title, "WIDS Cellular (CL) Requirements");
  assert.match(by.get("WIDS-CL-1")!.text, /\nThreshold\/Objective: O\nAlternative: Optional$/);
});

test("CSfC MSC CP 1.3.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-msc-cp-1-3.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 214);
  assert.equal(r.filter((x) => !x.parent_ref).length, 13);
  assert.equal(by.get("MSC-SR-24")!.text, "All solution components (Firewalls, VPN Gateways, Authentication Servers, etc) must use software and firmware signing algorithms in Table 2.\nThreshold/Objective: O\nAlternative: Optional", "a one-letter cell read apart from the description");
  assert.equal(by.get("MSC-PS-4")!.text, "Requirement has been relocated to the CSfC Key Management Requirements Annex.");
  assert.match(by.get("MSC-SR-14")!.text, /data in transit \.\n/, "footnote mark left out");
});

test("CSfC EG Annex 1.2.0: requirement tables by digraph, by number, with the twice-printed IDs", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-eg-annex-1-2.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 73);
  assert.equal(r.filter((x) => !x.parent_ref).length, 5);
  assert.deepEqual(r.filter((x) => x.parent_ref === "AR").map((x) => x.ref).slice(0, 3), ["EG-AR-1", "EG-AR-2", "EG-AR-3"]);
  assert.match(by.get("EG-AR-25")!.text, /^\(Table 8\) The Gray Management Network must be used exclusively[\s\S]*\n\n\(Table 11\) The VPN Components must use protocols/);
  assert.equal(by.get("EG-AR-7")!.text, "An Outer Firewall is required between the Outer Encryption Component and the Black Network.\nThreshold/Objective: T=O\nCapability Package: MA/MSC");
  assert.equal(by.get("EG-TR-0")!.parent_ref, "TR");
});

test("CSfC Campus WLAN CP 3.2.0: requirement tables by digraph, with their columns", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("nsa-csfc-wlan-cp-3-2.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 332);
  assert.equal(r.filter((x) => !x.parent_ref).length, 23);
  assert.equal(by.get("WLAN-EU-13")!.text, "The EUD must lock the screen and require user re-authentication after an AO-approved period of inactivity.\nThreshold/Objective: T=O");
  assert.equal(by.get("WLAN-PR-4")!.text, "EUDs must be provisioned over the provisioning WLANs.\nThreshold/Objective: T\nAlternative: WLAN-PR-5");
  assert.match(by.get("WLAN-PS-11")!.text, /physically separate components, such that no component is used for more than one function\.\nThreshold\/Objective: T=O$/, "description runs past the page break");
  assert.equal(by.get("WLAN-MFA-2")!.text.split("\n").at(-1), "Alternative: WLAN-MFA-1 or WLAN-MFA-3");
  assert.deepEqual([by.get("WLAN-GD-32")!.parent_ref, by.get("GD")!.title], ["GD", "Use and Handling of Solutions Requirements"], "GD runs on in Table 34");
});

test("CJIS Security Policy 6.1 (Requirements Companion Document): one requirement per location, with its cells", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("fbi-cjis-6-1.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 327);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref).join(" "), "1-4 5-1 AC AT AU CA CM CP IA IR MA MP PE PL PS RA SA SC SI SR 5-20");
  assert.equal(by.get("AC-11(1)")!.title, "(1) DEVICE LOCK | PATTERN-HIDING DISPLAYS");
  assert.equal(by.get("AC-11(1)")!.text, "Conceal, via the device lock, information previously visible on the display with a publicly viewable image.\nAudit / Sanction Date: Existing\nPriority: P4\nIaaS: Agency\nPaaS: Both\nSaaS: Both");
  assert.match(by.get("AC-20")!.text, /systems; or\nAudit \/ Sanction Date: Existing\n[^]*\nb\. Prohibit [^]*\nAudit \/ Sanction Date: 10\/1\/2024\n/, "cells after each run of rows that share them");
  assert.match(by.get("SC-13")!.text, /^a\. Determine the use of encryption/, "ID printed at the foot of the page");
  assert.match(by.get("SA-15(3)")!.text, /^Ver 6\.0 Location: SA-15\(1\)\n/);
  assert.match(by.get("3.2.2(3)")!.text, /Responsibility for the management and control of security requirements for information systems which process, CJI;\na\. Set and enforce/, "overprinted lines back in their row");
});

test("CISA TIC 3.0 Security Capabilities Catalog 3.3: capabilities by table, with their CSF mapping", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("cisa-tic-3-scc-3-3.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 116);
  assert.equal(r.filter((x) => !x.parent_ref).length, 13);
  assert.equal(by.get("3.UNI.BRECO")!.title, "Backup and Recovery");
  assert.equal(by.get("3.UNI.BRECO")!.text, "Backup and recovery entails keeping copies of configuration and data, as needed, to allow for the quick restoration of service in the event of malicious incidents, system failures, or corruption.\nNIST CSF Mapping: GV.OC, GV.PO, ID.AM, PR.DS, PR.IR, RS.MI, RC.RP");
  assert.equal(by.get("3.UNL.SCRMA")!.parent_ref, "3.UNI", "printed 3.UNL, kept");
  assert.equal(by.get("3.PEP.EM.EDRPR")!.parent_ref, "3.PEP.EM", "printed with a space");
  assert.equal(by.get("3.PEP.UN")!.title, "Unified Communications and Collaboration (UCC) PEP Security Capabilities");
});

test("DoD Cloud Computing SRG (CSP SRG V1R7): Sections 1 to 6 and Table D-1", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dod-cc-srg-csp-v1r7.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 148);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "D-1"]);
  assert.equal(by.get("5.2.1")!.title, "Legal Jurisdiction and Location");
  assert.equal(by.get("5.2.1.1")!.parent_ref, "5.2.1");
  assert.match(by.get("5.2.1")!.text, /as described in DODI 8510\.01\. The contracting officer will provide/, "a paragraph cut by a page break");
  assert.match(by.get("5.5.2.2.2")!.text, /\no 48 Code of Federal Regulations \(CFR\) Subpart 4\.4/);
  assert.equal(by.get("AC-7")!.parent_ref, "D-1");
  assert.match(by.get("AC-7")!.text, /^For privileged users, DoW requires an account lock after three unsuccessful attempts[^]*\nImpact Level: IL4, IL5, IL6$/);
  assert.equal(by.get("MA-5(2)")!.text, "Impact Level: IL6");
});

test("DoDI 8582.01 (Dec 2019): Sections 1 to 3, Table 1 in 3.2.c", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dodi-8582-01.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 33);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3"]);
  assert.equal(by.get("2.1")!.title, "DoD Chief Information Officer (CIO)");
  assert.equal(by.get("3.3.a")!.title, "Cyber Incident Reporting Requirement");
  assert.equal(by.get("3.3.a.(2)")!.parent_ref, "3.3.a");
  assert.match(by.get("3.3")!.text, /process, store, or transmit DoD CUI as specified/, "a paragraph cut by a page break");
  assert.match(by.get("1.1.a")!.text, /^Applies to:\n\(1\) OSD, the Military Departments/);
  assert.match(by.get("3.2.c")!.text, /\nTable 1\. Basic Safeguarding Requirements\nBASIC SAFEGUARDING REQUIREMENT: Limit information system access to authorized users, [^\n]*; NIST SP 800-171 REQUIREMENT: 3\.1\.1\n/);
  assert.match(by.get("3.2.c")!.text, /NIST SP 800-171 REQUIREMENT: 3\.14\.5$/);
});

test("DoDI 5200.48 (Mar 2020): Sections 1 to 5, tables and figures in the items they follow", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dodi-5200-48.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 148);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "4", "5"]);
  assert.equal(by.get("2.1")!.title, "USD(I&S)");
  assert.equal(by.get("5.2")!.title, "Misuse or UD of CUI");
  assert.match(by.get("3.4.f")!.text, /\nFigure 2\. CUI Designation Indicator for All Documents and Material\nControlled by: \[Name of DoD Component\] \(Only if not on letterhead\)\n/);
  assert.match(by.get("4.3.b")!.text, /\nTable 2\. Dissemination Control and Distribution Statement Markings\nNEW LDC: NONE – Publicly Releasable AFTER Review; ALIGNMENT TO CURRENT DISTRIBUTION STATEMENTS\*: DISTRO A\n/);
  assert.match(by.get("3.7.j")!.text, /\nTable 1\. DoD CUI Registry Category Examples\nCategory: NNPI; Proposed Defense Description: /);
  assert.match(by.get("3.10.d")!.text, /\nFigure 3\. Notice and Consent\n"You are accessing a U\.S\. Government/);
});

test("DoD 8140 series: DoDD 8140.01 and DoDM 8140.03", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dod-8140.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 188);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["8140.01", "8140.03"]);
  assert.equal(r.filter((x) => x.kind === "Requirement" && x.ref.startsWith("8140.01 ")).length, 68);
  assert.equal(by.get("8140.01 2.1")!.title, "DoD Chief Information Officer (DoD CIO)");
  assert.equal(by.get("8140.03 3.2.b.(1).(a)")!.title, "Education");
  assert.equal(by.get("8140.03 3.2.b.(1).(a).3")!.parent_ref, "8140.03 3.2.b.(1).(a)");
  assert.match(by.get("8140.03 3.2.b.(1).(a).3")!.text, /can be verified\.\na\. For these purposes, demonstration of continuous work/);
  assert.match(by.get("8140.03 3.1.d")!.text, /\nFigure 1\. Sample Work Role Qualification Matrix$/);
});

test("DoDI 8500.01 (Change 1, 2019): paragraphs 1 to 8 and Enclosures 2 and 3", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dodi-8500-01.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 302);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "7", "8", "E2", "E3"]);
  assert.equal(by.get("3.a")!.title, "Risk Management");
  assert.equal(by.get("E2.2")!.title, "DIRECTOR, DISA");
  assert.equal(by.get("E3.17")!.title, "ISOs of DoD IT");
  assert.equal(by.get("E3.9.a.(1)")!.title, "Information Systems");
  assert.match(by.get("E2.1.e")!.text, /^Coordinates with the Under Secretary of Defense for Personnel and Readiness \(USD\(P&R\)\) to:\n\(1\) Ensure personnel identity policies/);
  assert.match(by.get("E3.2.b")!.text, /\nFigure 1\. Three-Tiered Approach to Risk Management\n\(1\) Risk management at Tier 1/);
  assert.match(by.get("E2.9.i")!.text, /configuration of IA- and IA-enabled/, "the space kept before \"and\"");
});

test("EBSA Cybersecurity Program Best Practices (2024): the twelve practices", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dol-ebsa-cyber-best-practices.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.deepEqual(r.map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  assert.equal(by.get("1")!.title, "A Formal, Well Documented Cybersecurity Program");
  assert.equal(by.get("6")!.title, "Assets or Data Stored in a Cloud or Managed by a Third Party Service Provider are Subject to Appropriate Security Reviews and Independent Security Assessments");
  assert.match(by.get("1")!.text, /\n• Restore normal operations and services\.\nEstablish strong security policies/);
  assert.match(by.get("1")!.text, /\n18\. Encryption to protect all sensitive information transmitted and at rest\.$/);
  assert.match(by.get("5")!.text, /\n» Deploy phishing-resistant Multi-Factor Authentication \(MFA\) if possible\n/);
});

test("MCO 5239.2B (Nov 2015): paragraphs 1 to 6 and Appendix A", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("mco-5239-2b.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 216);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "A"]);
  assert.equal(by.get("4.a")!.title, "Commander’s Intent and Concept of Operations");
  assert.equal(by.get("4.a.(3).(e)")!.title, "Commander, MARFORCYBER shall");
  assert.equal(by.get("4.a.(3).(o)")!.title, "Prohibited Activities");
  assert.match(by.get("4.a.(3).(o)")!.text, /\n4\. Users will not participate in, install, configure, or use unauthorized peer-to-peer \(P2P\) technologies\.\n/);
  assert.equal(by.get("A.2.(1)")!.parent_ref, "A.2");
  assert.equal(by.get("2")!.text, "MCO 5239.2A, MARADMIN 333/08");
});

test("SECNAVINST 5239.3C and SECNAV M-5239.3", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("secnav-5239.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 264);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["5239.3C", "M-5239.3"]);
  assert.equal(r.filter((x) => x.kind === "Requirement" && x.ref.startsWith("5239.3C ")).length, 86);
  assert.match(by.get("5239.3C 4")!.text, /the Chief of Naval Operations \(CNO\), the Commandant of the Marine Corps \(CMC\), and all subordinate U\.S\. Navy and U\.S\. Marine Corps organizations\./, "the OCR fixes");
  assert.equal(by.get("5239.3C E2.1")!.title, "The DON CIO shall");
  assert.equal(by.get("M-5239.3 2")!.title, "Cybersecurity Organization");
  assert.equal(by.get("M-5239.3 2.3")!.title, "Department of the Navy Chief Information Officer (DON CIO)");
  assert.match(by.get("M-5239.3 2.1")!.text, /^The DON CIO executes significant legal authorities/);
  assert.equal(by.get("M-5239.3 2.3.f.(1)")!.parent_ref, "M-5239.3 2.3.f");
});

test("DOC Enterprise Cybersecurity Policy 1.1 (2022): sections and lettered lists", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-ecp-v1.1.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 132);
  assert.equal(by.get("1.4")!.text, "Reference Appendix A.");
  assert.equal(by.get("4.1.13")!.title, "Program Management");
  assert.match(by.get("3.1.iv")!.text, /destruction of:\na\. information collected or maintained by or on behalf of DOC; and\nb\. information systems used/);
  assert.match(by.get("2.3")!.text, /This framework publishes:\n• Policy as the primary mechanism/);
  assert.equal(by.get("4.2.iv")!.text, "Inspect computers, smartphones, and any other device or media that have been transported outside the U.S. for compromise prior to any physical or logical connection to any DOC information system.");
  assert.equal(by.get("3.1")!.kind, "Domain", "3.1 holds a list, so it is a heading");
});

test("ED Cybersecurity Policy ACSD-OCIO-004 (2019, rev. 2023): sections, roles and responsibilities", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("ed-acsd-ocio-004.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 154);
  assert.equal(by.get("V.C.1")!.title, "Chief Information Officer");
  assert.equal(by.get("V.C.1")!.kind, "Domain");
  assert.equal(by.get("V.B.2")!.kind, "Requirement", "the Deputy Secretary has no list");
  assert.match(by.get("V.B.1.b")!.text, /destruction of:\n\(1\) Information collected or maintained by or on behalf of the ED; and\n\(2\) Information systems/);
  assert.match(by.get("IV")!.text, /defense-in-depth security structure\. Access to all ED information must be limited based on a least-privilege approach/);
  assert.match(by.get("IV")!.text, /\nFigure 1 – Department Information Security Program Policy Hierarchy$/);
  assert.equal(by.get("V.E.2.h")!.text, "Shares only the minimum PII from ED systems and applications that is necessary and relevant for the purposes it was originally collected.");
});

test("USDA DR 3575-004 (Nov 2023): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3575-004.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 193);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("This USDA ITSB policy will assist system owners in establish"));
});

test("USDA DR 3505-003 (Aug 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3505-003.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 215);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions", "Background", "Policy", "Account Management", "Access Enforcement", "Information Flow Enforcement", "Separation of Duties", "Least Privilege", "Unsuccessful Login Attempts", "System Use Notification", "Concurrent Session Control", "Session Lock", "Session Termination", "Permitted Actions Without Identification or Authentication", "Remote Access", "Wireless Access", "Access Control for Mobile Devices and Laptops", "Use of External Information Systems", "Information Sharing", "Publicly Accessible Content", "Roles and Responsibilites", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Only individuals with an established need-to-know role recei"));
});

test("USDA DR 3505-005 (Nov 2018): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3505-005.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 197);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellation", "Background", "Scope", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("All Mission Areas, agencies, and staff offices will comply w"));
});

test("USDA DM 3505-005 (Nov 2018): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dm-3505-005.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 251);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Background", "Scope", "Procedures", "Departmental Incident Management Procedures", "Agency and Staff Office Incident Management Procedures", "Notification to Congress about Incidents Procedures", "Annual and Quarterly Incident Reporting Procedures", "Incident Management Preparation Procedures", "Roles and Responsibilities", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("Appropriately managing suspected and actual incidents affect"));
});

test("USDA DR 3515-001 (Oct 2011): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3515-001.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 47);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Policy Exception Requirements", "Procedures and Guidance", "Responsibilities"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Agencies may use web measurement and customization technolog"));
});

test("USDA DR 3515-002 (Oct 2020): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3515-002.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 91);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Scope", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("The Department will comply with OMB memoranda M-01-05, Guida"));
});

test("USDA DR 3515-003 (Jul 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3515-003.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 64);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Instructions on Redaction", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("All USDA personnel will adhere to this policy to ensure comp"));
});

test("USDA DR 3520-002 (Jul 2019): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3520-002.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 206);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Background", "Scope", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Addresses roles and responsibilities;"));
});

test("USDA DR 3530-004 (Jun 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3530-004.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 48);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("It is USDA policy that direct connection of agriculture netw"));
});

test("USDA DR 3530-006 (Jul 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3530-006.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 152);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles And Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Security practices are mandatory for systems throughout thei"));
});

test("USDA DR 3530-007 (Aug 2024): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3530-007.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 101);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("USDA conforms to NIST encryption standards and criteria for "));
});

test("USDA DR 3530-008 (May 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3530-008.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 54);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("The Mission Area, agency, or staff office Mainframe System O"));
});

test("USDA DR 3540-004 (May 2023): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3540-004.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 71);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Insertion of counterfeit components;"));
});

test("USDA DR 3540-005 (Jun 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3540-005.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 163);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("The USDA will use its Departmental RMF, managed by the Offic"));
});

test("USDA DR 3545-001 (Sep 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3545-001.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 65);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("The ISA Program will require all USDA personnel to complete "));
});

test("USDA DR 3545-003 (Sep 2021): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3545-003.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 124);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Scope", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a(1)")!.text.startsWith("Develop and implement procedures that address personnel suit"));
});

test("USDA DR 3571-001 (Oct 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3571-001.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 145);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions and Cancellations", "Background", "Emergency Operations in Context", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("An ISCP documents procedures to assess the nature and scope "));
});

test("USDA DR 3575-002 (Jun 2026): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3575-002.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 106);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles And Responsibilities", "Penalties And Disciplinary Actions For Noncompliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("Mission Areas, agencies, and staff offices will set, impleme"));
});

test("USDA DR 3575-003 (Jul 2022): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3575-003.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 74);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Scope", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("USDA Mission Areas, agencies, and staff offices will ensure "));
});

test("USDA DR 3580-004 (Nov 2018): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3580-004.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 196);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Special Instructions/Cancellations", "Background", "Scope", "Policy", "Securing USDA Information", "Remote Access Infrastructure", "Remote Client Device Security", "Physical Security Protection", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("Requirements and security controls for client devices will b"));
});

test("USDA DR 3580-005 (Nov 2018): sections and requirements", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("usda-dr-3580-005.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 113);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.title), ["Purpose", "Scope", "Special Instructions/Cancellations", "Background", "Policy", "Roles and Responsibilities", "Penalties and Disciplinary Actions for Non-Compliance", "Policy Exceptions", "Inquiries"]);
  assert.ok(by.get("5.a")!.text.startsWith("Government furnished desktop computers, when used remotely f"));
});

test("DOT Order 1351.37 (2011): sections, numbered paragraphs and the missing page", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dot-order-1351-37.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 385);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["37.1", "37.2", "37.3", "37.4", "37.5", "37.6", "37.7", "37.8", "37.9", "37.10"]);
  assert.equal(by.get("37.4.6")!.kind, "Domain");
  assert.equal(by.get("37.3.5.2")!.text, "Any public users of any DOT information systems.");
  assert.match(by.get("37.5.30.8")!.text, /his or her “root” or “administrative” access rights/);
  assert.match(by.get("37.5")!.text, /\nComponent Level\n• Component Administrators\n/);
  assert.ok(by.get("37.10.2.4")!.text.endsWith("the DOT CISO deems more"));
});

test("DOC Software License Management Policy (2018): numbered as printed", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-software-license-mgmt-2018.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 40);
  assert.equal(by.get("5.1.3")!.text, "Issue software license management policy and guidance.");
  assert.match(by.get("4.2.2")!.text, /inventory tools to:\na\. Ensure only approved, owned/);
  assert.match(by.get("3.0")!.text, /^• Public Law: 113-291/);
  assert.equal(by.get("5.2")!.title, "DOC Software Manager (DOCSM)");
});

test("DOC Controlled Unclassified Information (CUI) Policy (2019): numbered as printed", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-cui-policy-2019.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 40);
  assert.equal(by.get("3.a(2)")!.text, "The Information Security Oversight Office (ISOO), a NARA component, performs the duties assigned to NARA as the CUI Executive Agent.");
  assert.equal(by.get("7.b")!.title, "CUI Program Manager (PM)");
  assert.match(by.get("7.b")!.text, /The Working Group will consist of representatives/, "the footnote mark is left out");
  assert.match(by.get("7.a")!.text, /\n• Establishing processes for decontrolling CUI;\n/);
});

test("DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy (2020): headings as IDs", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-it-eol-policy-2020.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 9);
  assert.equal(by.get("Scope")!.text, "The provisions of this policy are applicable throughout the Department of Commerce, including all DOC Bureaus and Programs.");
  assert.equal(by.get("System Owner")!.parent_ref, "Responsibilities");
  assert.match(by.get("Authorities")!.text, /^• Title 44, United States Code, Chapter 35/);
});

test("DOC Internet Protocol Version 6 (IPv6) Policy (2021): numbered as printed", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-ipv6-policy-2021.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 13);
  assert.equal(by.get("11")!.title, "Vendors");
  assert.match(by.get("5")!.text, /\n◦ At least 50% of IP-enabled assets/);
  assert.match(by.get("13")!.text, /^Deputy Secretary \(DepSec\)\n• Ensures OMB IPv6 transition compliance and consistency across the agency; and\n• Provides agency-wide guidance for IPv6 implementation\.\nChief Information Officer \(CIO\)\n/);
});

test("DOC IT Policy Development Policy (2021): numbered as printed", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-it-policy-development-2021.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 106);
  assert.equal(by.get("7.4.1.1")!.text, "The default review cycle is once every three years.");
  assert.equal(by.get("5.0")!.title, "Cancellation/Augmentation of Existing Policy");
  assert.equal(by.get("5.0")!.text, "None.");
  assert.equal(by.get("B.1")!.title, "Policy Type Style");
  assert.equal(by.get("8.3")!.title, "Role of Responsible Office Director");
});

test("DOC SPA&A Handbook 1.1 (2025): sections 1 to 5, with the RMF task tables in their sections", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("doc-spaa-handbook-v1.1.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 60);
  assert.equal(by.get("4.4.3")!.title, "RMF Task S-3: Control Allocation");
  assert.equal(by.get("1.4")!.title, "Authorities: Statutes, Federal Mandates, Department Mandates and Federal Guidance");
  assert.match(by.get("4.1")!.text, /\nTable 4-1: Prepare Step Task Details\nTask: Task P-1: Risk Management Roles; Activity: Identify and assign individuals to specific roles associated with security and privacy risk management; Outcome: Defined formal RMF roles and responsibilities\n/);
  assert.match(by.get("4.1.2")!.text, /Tiers:\n◦ Level 1: Department\n◦ Level 2: Operating unit\n/);
  assert.match(by.get("1.3")!.text, /\(Office of the Secretary and operating units\)\./, "the footnote mark is left out");
});

test("DHS 4300B.102 v10.1 (2018): sections 1.0 to 6.13 and the control table, one requirement per row", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("dhs-4300b-102-v10.1.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 553);
  assert.equal(by.get("AC")!.title, "Access Control");
  assert.equal(by.get("AC-2(9)")!.title, "Account Management Restrictions On Use Of Shared / Group Accounts");
  assert.match(by.get("AC-1")!.text, /\nProtect Function: PR\.AC-1, PR\.AC-3, PR\.AC-4, PR\.AC-6\*\nSupplemental Policy Guidance:\nThe DHS NSS 4300B Policy, along with/);
  assert.match(by.get("AC-1")!.text, /\nC: H, M, L; I: H, M, L; A: H, M, L$/);
  assert.match(by.get("AP-1")!.text, /\nC: H, M; I: H, M, L; A: H, M, L$/, "the privacy pages print L M H");
  assert.match(by.get("AC-2(9)")!.text, /based on an organization’s mission, a documented justification/, "a cell that runs on to the next page");
  assert.match(by.get("6.8")!.text, /Plan \(SSP\)\.$/, "the footnote mark is left out");
});

test("CISA HVA Control Overlay 2.0 (2021): the overlay's controls, one per requirement", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("cisa-hva-overlay-v2.0.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 126);
  assert.equal(by.get("AC-2(2)")!.title, "Account Management | Automated Temporary and Emergency Account Management");
  assert.equal(by.get("PL-10")!.title, "Baseline Selection");
  assert.equal(by.get("AU-6(3)")!.parent_ref, "Enterprise Controls");
  assert.match(by.get("AC-2")!.text, /^Control Selection Rationale: User and system account management/);
  assert.match(by.get("AC-2")!.text, /\nControl Direction: The organization should:\nItem e: require approvals by at least two/);
  assert.match(by.get("AC-2")!.text, /\nCSF Function Mapping: Protect, Detect$/);
  assert.match(by.get("SA-11(4)")!.text, /unavailable to automated analytic tools and techniques/, "a table that runs on to the next page");
});

test("DHS 4300A Sensitive Systems Handbook v12.0 (2015): sections 1.0 to 7.0, tables kept in the text", () => {
  const rows = parseProfileRows(parseCsv(fs.readFileSync(new URL("dhs-4300a-handbook-v12.0.csv", dir), "utf8")));
  const by = new Map(rows.reqs.map((x) => [x.ref, x]));
  assert.equal(rows.reqs.filter((x) => x.kind === "Requirement").length, 208);
  assert.equal(by.get("3.0")!.title, "MANAGEMENT POLICIES");
  assert.equal(by.get("3.0")!.kind, "Domain");
  assert.equal(by.get("3.9.1.2.5.7")!.parent_ref, "3.9.1.2.5");
  assert.equal(by.get("2.1.1")!.text, "The DHS CISO acts as the DHS Senior Agency Information Security Officer (SAISO).");
  assert.match(by.get("1.4")!.text, /\n1\.4\.14 Privacy Sensitive System\n.*\n1\.4\.1 Privileged User\n/, "the PDF's definitions restart at 1.4.1");
  assert.match(by.get("3.3")!.text, /\nContractors and Outsourced Operations Responsibilities\nComponent CISOs\/ISSMs: Establish and maintain a contractor and outsourced operations policy for the Component\n/);
  assert.match(by.get("3.9.13")!.text, /\nDecision: Interim Authorization to Operate \(IATO\) \(for systems in development testing and prototype systems only\); Criteria: The AO may issue an IATO/);
  assert.match(by.get("3.15")!.text, /\nArtifact: Key Security Controls Security Assessment Results; Required Action: Key security controls are evaluated and updated; Frequency: Annual;/, "a row split over the page");
  assert.match(by.get("5.8.2.2")!.text, /\n4\. Audience\nFor all three tiers/);
});

test("AFI 17-101 (Feb 2020): chapters 1 to 9, Table 3.1 in 3.17", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dafi-17-101.csv", dir), "utf8"))).reqs;
  const by = new Map(r.map((x) => [x.ref, x]));
  assert.equal(r.filter((x) => x.kind === "Requirement").length, 267);
  assert.deepEqual(r.filter((x) => !x.parent_ref).map((x) => x.ref), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  assert.equal(by.get("3")!.title, "RMF Roles and Responsibilities");
  assert.equal(by.get("3.3")!.title, "Authorizing Official (AO)");
  assert.equal(by.get("3.3")!.kind, "Domain");
  assert.equal(by.get("3.3.15")!.text, "Will not delegate authorization decision authority (i.e., to formally accept risk for a system) in accordance with DoDI 8510.01. (T-0)");
  assert.equal(by.get("5.1.1")!.title, "PIT");
  assert.match(by.get("3.17")!.text, /\nRole: ISSM\*\+; Appointed\/ Identified By: PM or ISO; Rank Minimum: Any; Reference\(s\): DoDI 8510\.01\n/);
  assert.match(by.get("9.4.2")!.text, /FM%20Control%20Implementation%20Guidance\.xlsx$/);
});

test("CSF 2.0 has its six Functions and no withdrawn CSF 1.1 subcategories; ASVS has chapters V1 to V17", () => {
  const csf = parseProfileRows(parseCsv(fs.readFileSync(new URL("nist-csf-2.0.csv", dir), "utf8"))).reqs;
  assert.deepEqual(csf.filter((r) => !r.parent_ref).map((r) => r.ref), ["GV", "ID", "PR", "DE", "RS", "RC"]);
  assert.ok(!csf.some((r) => r.ref === "ID.BE-02" || r.ref === "PR.IP-01"), "withdrawn CSF 1.1 items are left out");
  assert.ok(csf.some((r) => r.ref === "GV.OC-01" && /mission/.test(r.text)));
  const asvs = parseProfileRows(parseCsv(fs.readFileSync(new URL("owasp-asvs-5.0.0.csv", dir), "utf8"))).reqs;
  assert.equal(asvs.filter((r) => !r.parent_ref).length, 17);
  assert.ok(asvs.filter((r) => r.kind === "Requirement").every((r) => /^Level [123]$/.test(r.title)));
});

test("DoD CMMC Level 2 Assessment Guide: the 110 requirements under their 14 domains and CMMC IDs, with the guide's sections", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dod-cmmc-l2-assessment-guide.csv", dir), "utf8"))).reqs;
  const doms = r.filter((x) => x.kind === "Domain"), reqs = r.filter((x) => x.kind === "Requirement");
  assert.deepEqual(doms.map((x) => x.ref), ["AC", "AT", "AU", "CM", "IA", "IR", "MA", "MP", "PS", "PE", "RA", "CA", "SC", "SI"]);
  assert.equal(reqs.length, 110);
  assert.ok(reqs.every((x) => x.parent_ref === x.ref.slice(0, 2) && /^[A-Z]{2}\.L2-3\.\d+\.\d+$/.test(x.ref) && x.title));
  assert.ok(reqs.every((x) => /\n\nFurther discussion:\n/.test(x.text) && /\n\nExample( \d)?:\n/.test(x.text) && /\n\nPotential assessment considerations:\n• /.test(x.text) && /\n\nKey references:\n• NIST SP 800-171 Rev\.? 2 3\./.test(x.text)), "PE.L2-3.10.2 reads \"Rev 2\" in the guide");
  const by = new Map(reqs.map((x) => [x.ref, x]));
  const ac1 = by.get("AC.L2-3.1.1")!;
  assert.equal(ac1.title, "Authorized Access Control [CUI Data]");
  assert.match(ac1.text, /^Limit system access to authorized users, processes acting on behalf of authorized users, and devices \(including other systems\)\.\n\nFurther discussion:\nIdentify users, processes, and devices/);
  assert.match(ac1.text, /\n\nExample 1:\nYour company maintains a list[^\n]+\[a,d\]\.\n\nExample 2:\n/);
  assert.match(ac1.text, /\n\nKey references:\n• NIST SP 800-171 Rev\. 2 3\.1\.1\n• FAR Clause 52\.204-21 b\.1\.i$/);
  assert.match(by.get("AC.L2-3.1.19")!.text, /\n\nKey references:\n• NIST SP 800-171 Rev\. 2 3\.1\.19$/, "the guide's singular KEY REFERENCE heading");
  assert.match(by.get("AC.L2-3.1.19")!.text, /e-readers\.\nBecause the use of cryptography/, "a paragraph across a page break, without the running header");
  assert.ok(!reqs.some((x) => /CMMC Assessment Guide – Level 2 \||800-171A, p\. \d|ASSESSMENT OBJECTIVES|DISCUSSION \[NIST/.test(x.text)), "no running headers, footnotes or the sections the CMMC pages already show");
  assert.ok(!/one hour\d/.test(r.map((x) => x.text).join("\n")), "footnote marks are removed");
});

test("DoD CMMC Level 1 Assessment Guide: the 15 requirements under their 6 domains and CMMC IDs, from DoD's PDF", () => {
  const r = parseProfileRows(parseCsv(fs.readFileSync(new URL("dod-cmmc-l1-assessment-guide.csv", dir), "utf8"))).reqs;
  assert.deepEqual(r.filter((x) => x.kind === "Domain").map((x) => x.ref), ["AC", "IA", "MP", "PE", "SC", "SI"]);
  const reqs = r.filter((x) => x.kind === "Requirement");
  assert.equal(reqs.length, 15);
  assert.equal(reqs.at(-1)!.ref, "SI.L1-b.1.xv");
  assert.ok(reqs.every((x) => x.title.endsWith("[FCI Data]") && /\n\nFurther discussion:\n/.test(x.text) && /\n\nPotential assessment considerations:\n• /.test(x.text) && /\n\nKey references:\n• FAR Clause 52\.204-21 b\.1\.[ivx]+(\n• NIST SP 800-171 Rev\. 2 3\.\d+\.\d+)+$/.test(x.text)), "PE.L1-b.1.ix names three SP 800-171 requirements");
  const ac = reqs[0];
  assert.match(ac.text, /^Limit information system access to authorized users, processes acting on behalf of authorized users, or devices \(including other information systems\)\.\n\nFurther discussion:\n/);
  assert.match(ac.text, /\n\nExample 2:\nA coworker wants to buy a new multi-function printer\/scanner\/fax device/);
  assert.ok(!reqs.some((x) => /CMMC Assessment Guide – Level 1|800-171A, p\. \d|ASSESSMENT OBJECTIVES/.test(x.text)), "no running headers, footnotes or objectives");
});
