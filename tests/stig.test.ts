import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseCkl, parseCklb, parseChecklist, unzipChecklists, parseCciList, cciIndexToControl, controlsForCcis, controlStigResult, xmlDecode, type CciMap } from "../src/lib/stig-core.ts";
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
