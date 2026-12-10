import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { normStatus, parseCkl, parseCklb, parseChecklist, unzipChecklists, parseCciList, cciIndexToControl, controlsForCcis, controlStigResult, xmlDecode, type CciMap } from "../src/lib/stig-core.ts";
import { makeCkl, makeCklb, makeZip } from "./stig/fixtures.ts";

const cci: CciMap = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "data", "cci", "cci-map.json"), "utf8"));

test("bundled CCI list maps known CCIs", () => {
  assert.deepEqual(cci.items["CCI-000366"].r5, ["cm-6"]);
  assert.deepEqual(cci.items["CCI-000015"].r5, ["ac-2.1"]);
  assert.ok(Object.keys(cci.items).length > 5000);
  assert.equal(cciIndexToControl("AC-17 (2) (a)"), "ac-17.2");
  assert.equal(cciIndexToControl("CM-6 b"), "cm-6");
  assert.equal(cciIndexToControl("PM-9 a 1"), "pm-9");
});

test("CCI list parser rejects DTDs and non-CCI XML", () => {
  assert.throws(() => parseCciList('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e "boom">]><cci_list></cci_list>'), /DTD/);
  assert.throws(() => parseCciList("<foo/>"), /Not a DISA CCI list/);
  const m = parseCciList('<cci_list xmlns="http://iase.disa.mil/cci"><metadata><version>X</version></metadata><cci_items><cci_item id="CCI-1"><definition>d &amp; e</definition><references><reference creator="NIST" title="NIST SP 800-53 Revision 5" version="5" index="SC-7 (5)" /></references></cci_item></cci_items></cci_list>');
  assert.deepEqual(m.items["CCI-1"], { d: "d & e", r4: [], r5: ["sc-7.5"] });
});

test(".ckl parsing: asset, STIG info, statuses, CCIs, overrides, entities", () => {
  const c = parseCkl(makeCkl("web01"));
  assert.equal(c.host.name, "web01");
  assert.equal(c.host.role, "Member Server");
  assert.equal(c.stigs[0].stigId, "TEST_Windows_Server_STIG");
  assert.equal(c.stigs[0].findings.length, 6);
  const f = c.stigs[0].findings;
  assert.deepEqual(f.map((x) => x.status), ["Open", "Open", "NotAFinding", "Not_Applicable", "Not_Reviewed", "Open"]);
  assert.equal(f[0].severity, "high");
  assert.deepEqual(f[0].ccis, ["CCI-002450"]);
  assert.equal(f[5].severityOverride, "medium");
  assert.equal(f[0].fixText, "Configure the setting per vendor guidance & policy.");
  assert.throws(() => parseCkl('<!DOCTYPE CHECKLIST [<!ENTITY x SYSTEM "file:///etc/passwd">]><CHECKLIST></CHECKLIST>'), /DTD/);
});

test(".cklb parsing matches .ckl semantics", () => {
  const c = parseCklb(makeCklb("db01"));
  assert.equal(c.format, "cklb");
  assert.equal(c.host.name, "db01");
  assert.equal(c.stigs[0].stigId, "TEST_DB_STIG");
  assert.deepEqual(c.stigs[0].findings.map((x) => x.status), ["Open", "Open", "NotAFinding", "Not_Applicable", "Not_Reviewed", "Open"]);
  assert.equal(c.stigs[0].findings[5].severityOverride, "medium");
  assert.equal(parseChecklist("x.cklb", Buffer.from(makeCklb("a"))).format, "cklb");
  assert.equal(parseChecklist("x.ckl", Buffer.from("﻿" + makeCkl("a"))).format, "ckl", "BOM tolerated");
});

test("ZIP archives of checklists", () => {
  const zip = makeZip([{ name: "site/web01.ckl", data: Buffer.from(makeCkl("web01")) }, { name: "db01.cklb", data: Buffer.from(makeCklb("db01")) }, { name: "readme.txt", data: Buffer.from("x") }]);
  const out = unzipChecklists(zip);
  assert.deepEqual(out.map((o) => o.name), ["web01.ckl", "db01.cklb"]);
  assert.equal(parseChecklist(out[0].name, out[0].data).host.name, "web01");
  assert.throws(() => unzipChecklists(makeZip([{ name: "a.txt", data: Buffer.from("x") }])), /no \.ckl/);
});

test("roll-up from findings to controls", () => {
  assert.deepEqual(controlsForCcis(["CCI-000366", "CCI-000015"], cci, "rev5"), ["cm-6", "ac-2.1"]);
  assert.equal(controlStigResult([{ status: "NotAFinding", severity: "low", ccis: [] }, { status: "Open", severity: "low", ccis: [] }]), "Other Than Satisfied");
  assert.equal(controlStigResult([{ status: "NotAFinding", severity: "low", ccis: [] }, { status: "Not_Applicable", severity: "low", ccis: [] }]), "Satisfied");
  assert.equal(controlStigResult([{ status: "NotAFinding", severity: "low", ccis: [] }, { status: "Not_Reviewed", severity: "low", ccis: [] }]), null, "unreviewed rules block a Satisfied result");
  assert.equal(controlStigResult([{ status: "Not_Applicable", severity: "low", ccis: [] }]), "Not Applicable");
  assert.equal(xmlDecode("&#x41;&#66;&lt;"), "AB<");
});

test("across systems: summed checklists, filters, most urgent first, and the CSV row", async () => {
  const { summarizeChecklists, stigMatches, stigOrder, stigFilterOf, stigCsvRow } = await import("../src/lib/stig-core.ts");
  const cl = (o: Partial<Parameters<typeof summarizeChecklists>[0][number]> = {}) => ({ host_name: "web01", open_cat1: 0, open_cat2: 0, open_cat3: 0, naf: 10, na: 0, not_reviewed: 0, total: 10, imported_at: "2026-11-01 10:00:00", ...o });
  const two = summarizeChecklists([cl({ open_cat1: 1, open_cat2: 2, naf: 6, na: 1, total: 10 }), cl({ host_name: "WEB01", not_reviewed: 4, naf: 4, total: 8, imported_at: "2026-10-01 09:00:00" })]);
  assert.deepEqual(two, { checklists: 2, hosts: 1, total: 18, cat1: 1, cat2: 2, cat3: 0, open: 3, naf: 10, na: 1, notReviewed: 4, compliance: 76.9, oldest: "2026-10-01 09:00:00" }, "hosts counted case-blind; compliance is Not a Finding of reviewed, applicable findings");
  assert.deepEqual(summarizeChecklists([]), { checklists: 0, hosts: 0, total: 0, cat1: 0, cat2: 0, cat3: 0, open: 0, naf: 0, na: 0, notReviewed: 0, compliance: null, oldest: null });

  const clean = summarizeChecklists([cl()]), none = summarizeChecklists([]), cat1 = summarizeChecklists([cl({ open_cat1: 2 })]), nr = summarizeChecklists([cl({ not_reviewed: 3 })]), cat2 = summarizeChecklists([cl({ open_cat2: 5 })]);
  const list = [clean, none, cat1, nr, cat2];
  const m = (k: Parameters<typeof stigMatches>[1]) => list.map((x) => stigMatches(x, k));
  assert.deepEqual(m("attention"), [false, false, true, true, false]);
  assert.deepEqual(m("cat1"), [false, false, true, false, false]);
  assert.deepEqual(m("open"), [false, false, true, false, true]);
  assert.deepEqual(m("notreviewed"), [false, false, false, true, false]);
  assert.deepEqual(m("none"), [false, true, false, false, false]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([stigFilterOf(null), stigFilterOf("bogus"), stigFilterOf("none")], ["attention", "attention", "none"]);
  assert.deepEqual([none, clean, cat2, nr, cat1].sort(stigOrder), [cat1, nr, cat2, clean, none], "CAT I, not reviewed, other open, clean, then no checklists");
  assert.deepEqual(stigCsvRow(two), ["2", "1", "1", "2", "0", "10", "1", "4", "76.9", "2026-10-01 09:00:00"]);
  assert.deepEqual(stigCsvRow(none).slice(-2), ["", ""]);
});

test("finding statuses: STIG Viewer words, short forms and pass/fail wording; a failed check stays open", () => {
  const cases: [string, string][] = [
    ["Open", "Open"], ["open", "Open"], ["Fail", "Open"], ["FAILED", "Open"], ["finding", "Open"],
    ["NotAFinding", "NotAFinding"], ["not_a_finding", "NotAFinding"], ["NF", "NotAFinding"], ["Pass", "NotAFinding"], ["passed", "NotAFinding"],
    ["Not_Applicable", "Not_Applicable"], ["not applicable", "Not_Applicable"], ["NA", "Not_Applicable"], ["N/A", "Not_Applicable"],
    ["Not_Reviewed", "Not_Reviewed"], ["", "Not_Reviewed"], ["error", "Not_Reviewed"],
  ];
  for (const [raw, want] of cases) assert.equal(normStatus(raw), want, raw);
});

test("severity overrides from other tools: High, CAT I", async () => {
  const { normOverride, parseCklb } = await import("../src/lib/stig-core.ts");
  assert.deepEqual(["High", "CAT I", "cat  iii", "Medium", "", "none"].map(normOverride), ["high", "high", "low", "medium", "", ""]);
  const c = parseCklb(JSON.stringify({ stigs: [{ stig_id: "X", rules: [{ group_id: "V-1", severity: "low", status: "open", overrides: { severity: { severity: "High", reason: "exposed" } } }] }] }));
  assert.equal(c.stigs[0].findings[0].severityOverride, "high");
});
