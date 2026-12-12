import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProfileRows, parseOscalCatalog, coverage, reviewProblem, KNOWN_FAMILIES, PROFILE_KINDS, ISSUING_ORGS, familiesByIssuer } from "../src/lib/profiles-core.ts";

test("a profile spreadsheet: ID required, parents must exist, types from the list, all rows or none", () => {
  const ok = parseProfileRows([["ID", "Parent", "Title", "Requirement text", "Type"], ["A.5", "", "Organizational controls", "", "Domain"], ["A.5.1", "A.5", "Policies", "Policies shall be defined.", ""], ["", "", "", "", ""]]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.reqs.map((r) => [r.ref, r.parent_ref, r.kind]), [["A.5", "", "Domain"], ["A.5.1", "A.5", "Requirement"]]);
  assert.match(parseProfileRows([["Title"], ["x"]]).errors[0], /No ID column/);
  const bad = parseProfileRows([["ID", "Parent", "Title", "Type"], ["1", "9", "x", ""], ["1", "", "dup", ""], ["2", "", "y", "Chapter"]]);
  assert.ok(bad.errors.some((e) => /appears twice/.test(e)));
  assert.ok(bad.errors.some((e) => /Chapter/.test(e)));
  assert.ok(bad.errors.some((e) => /parent 9 is not in the file/.test(e)));
});

test("an OSCAL catalog: groups are domains, controls and sub-controls are controls, statements become text", () => {
  const doc = { catalog: { metadata: { title: "Test Catalog", version: "2.0" }, groups: [{ id: "GV", title: "Govern", controls: [{ id: "GV.OC", title: "Context", parts: [{ name: "statement", prose: "Context is understood." }], controls: [{ id: "GV.OC-01", title: "Mission", parts: [{ name: "statement", prose: "The mission is understood." }] }] }] }] } };
  const r = parseOscalCatalog(doc);
  assert.deepEqual(r.errors, []);
  assert.equal(r.title, "Test Catalog"); assert.equal(r.version, "2.0");
  assert.deepEqual(r.reqs.map((x) => [x.ref, x.parent_ref, x.kind]), [["GV", "", "Domain"], ["GV.OC", "GV", "Control"], ["GV.OC-01", "GV.OC", "Control"]]);
  assert.equal(r.reqs[2].text, "The mission is understood.");
  assert.match(parseOscalCatalog({}).errors[0], /Not an OSCAL catalog/);
});

test("coverage counts only accepted mappings, explains its denominator, and leaves domains out", () => {
  const reqs = [{ ref: "D", kind: "Domain" }, { ref: "1", kind: "Requirement" }, { ref: "2", kind: "Requirement" }, { ref: "3", kind: "Requirement" }, { ref: "4", kind: "Requirement" }, { ref: "5", kind: "Requirement" }];
  const c = coverage(reqs, [
    { req_ref: "1", relation: "Full", review: "Accepted" },
    { req_ref: "2", relation: "Partial", review: "Accepted" }, { req_ref: "2", relation: "Full", review: "Rejected" },
    { req_ref: "3", relation: "Supporting", review: "Accepted" },
    { req_ref: "4", relation: "Full", review: "Awaiting review" },
  ]);
  assert.deepEqual({ total: c.total, full: c.full, partial: c.partial, supporting: c.supporting, awaiting: c.awaiting, unmapped: c.unmapped, excluded: c.excluded }, { total: 5, full: 1, partial: 1, supporting: 1, awaiting: 1, unmapped: 1, excluded: 1 });
  assert.equal(c.state.get("2"), "Partial", "a rejected full mapping does not count");
  assert.equal(c.state.get("4"), "Awaiting review", "an unreviewed mapping is not coverage");
  assert.match(c.explain, /1 of 5 requirements/);
  assert.match(c.explain, /not an assessment result/);
});

test("a mapping is accepted only by someone other than its author", () => {
  assert.match(reviewProblem({ review: "Accepted", createdBy: 3, reviewer: 3 })!, /Someone other/);
  assert.equal(reviewProblem({ review: "Accepted", createdBy: 3, reviewer: 4 }), null);
  assert.equal(reviewProblem({ review: "Rejected", createdBy: 3, reviewer: 3 }), null, "anyone may reject, the author too");
  assert.match(reviewProblem({ review: "Maybe", createdBy: 3, reviewer: 4 })!, /review decision/);
});

test("the known profile list covers the spec's priority and optional profiles with a kind and license note each", () => {
  for (const f of ["iso-27001", "soc2-tsc", "cis-controls", "cis-benchmarks", "pci-dss", "owasp-asvs", "nist-csf"]) assert.equal(KNOWN_FAMILIES.find((k) => k.family === f)?.priority, "Priority", f);
  for (const f of ["csa-ccm", "hitrust-csf", "isa-62443", "iso-27701", "iso-27017", "iso-27018", "iso-22301", "iso-42001"]) assert.equal(KNOWN_FAMILIES.find((k) => k.family === f)?.priority, "Optional", f);
  for (const k of KNOWN_FAMILIES) { assert.ok((PROFILE_KINDS as readonly string[]).includes(k.kind), k.family); assert.ok(k.license.length > 10, k.family); }
});

test("catalog entries for the federal, DoD, agency, industry, privacy and AI frameworks: one per family, each with an issuer", () => {
  const fams = KNOWN_FAMILIES.map((k) => k.family);
  assert.equal(new Set(fams).size, fams.length, "no family listed twice");
  for (const k of KNOWN_FAMILIES) assert.ok((ISSUING_ORGS as readonly string[]).includes(k.issuer), k.family);
  const expect: [string, string, string][] = [
    ["dfars-252.204-7012", "DoD", "Law or regulation"], ["fisma", "U.S. Congress", "Law or regulation"], ["dcsa-daapm", "DCSA", "Agency policy"],
    ["nispom-32cfr117", "DoD", "Law or regulation"], ["fbi-cjis", "FBI", "Agency policy"], ["omb-a-130", "OMB", "Agency policy"],
    ["omb-m-22-09", "OMB", "Agency policy"], ["omb-m-21-31", "OMB", "Agency policy"], ["omb-m-22-18", "OMB", "Agency policy"],
    ["eo-14028", "White House", "Law or regulation"], ["fips-201", "NIST", "Control framework"], ["cui-32cfr2002", "NARA", "Law or regulation"],
    ["cisa-tic-3", "CISA", "Guidance"], ["section-508", "Access Board", "Law or regulation"], ["dodi-8500.01", "DoD", "Agency policy"],
    ["dod-cc-srg", "DISA", "Agency policy"], ["dodi-5200.48", "DoD", "Agency policy"], ["dodm-5200.01", "DoD", "Agency policy"],
    ["dodi-8582.01", "DoD", "Agency policy"], ["dod-8140", "DoD", "Agency policy"], ["army-ar-25-2", "Army", "Agency policy"],
    ["secnav-5239", "DON", "Agency policy"], ["mco-5239.2", "USMC", "Agency policy"], ["dafi-17-101", "DAF", "Agency policy"],
    ["nsa-csfc", "NSA", "Agency policy"], ["va-6500", "VA", "Agency policy"], ["irs-pub-1075", "IRS", "Agency policy"],
    ["treasury-tdp-85-01", "Treasury", "Agency policy"], ["cms-is2p2", "CMS", "Agency policy"], ["cms-mars-e", "CMS", "Agency policy"],
    ["dos-12-fam-600", "DOS", "Agency policy"], ["nasa-npr-2810", "NASA", "Agency policy"], ["iso-27002", "ISO/IEC", "Control framework"],
    ["isaca-cobit", "ISACA", "Control framework"], ["itil", "PeopleCert", "Other"], ["hipaa-security-rule", "HHS", "Law or regulation"],
    ["sox-itgc", "U.S. Congress", "Law or regulation"], ["glba-safeguards", "U.S. Congress", "Law or regulation"], ["nerc-cip", "NERC", "Industry security standard"],
    ["eu-gdpr", "EU", "Law or regulation"], ["ccpa-cpra", "California", "Law or regulation"], ["nist-ai-rmf", "NIST", "Control framework"],
    ["eu-nis2", "EU", "Law or regulation"], ["eu-dora", "EU", "Law or regulation"],
  ];
  // Entries that have since been bundled, with the edition bundled.
  const BUNDLED_SINCE: Record<string, string> = { "nist-ai-rmf": "1.0", "hipaa-security-rule": "Nov 2020", "cui-32cfr2002": "Dec 2016", "nispom-32cfr117": "Aug 2021", "dfars-252.204-7012": "May 2024", "glba-safeguards": "FTC May 2024", "section-508": "Mar 2018", "irs-pub-1075": "Rev. 11-2021", "eu-gdpr": "2016/679", "eu-nis2": "2022/2555", "eu-dora": "2022/2554", "dos-12-fam-600": "CT:DS-449", "army-ar-25-2": "Apr 2019 (rev. Feb 2023)", "va-6500": "Sep 2026", "nasa-npr-2810": "Rev. F (Change 1)", "cms-is2p2": "Reviewed Jul 2026", "eo-14028": "May 2021 (as issued)", "omb-m-22-09": "Jan 2022", "omb-a-130": "Jul 2016", "hud-2400.25": "Rev. 5.0", "gsa-cio-2100.1": "2100.1R (Jun 2026)", "epa-cio-2150.6": "Feb 2024", "doi-375-dm-19": "Mar 2012 (#3941)", "nrc-md-12.5": "Oct 2020 (DT-20-11)", "doj-order-0904": "Nov 2023", "nsa-csfc-dar-cp": "DAR CP 5.1.0 (Mar 2026)", "nsa-csfc-km-annex": "KM Annex 3.0.0 (Mar 2026)", "nsa-csfc-skm-annex": "SKM Annex 3.0.0 (Mar 2026)", "nsa-csfc-cm-annex": "CM Annex 2.0.0 (Sep 2026)", "nsa-csfc-wids-annex": "WIDS/WIPS Annex 2.0.0 (Mar 2024)", "nsa-csfc-msc-cp": "MSC CP 1.3.0 (Mar 2026)", "nsa-csfc-eg-annex": "EG Annex 1.2.0 (Mar 2026)", "nsa-csfc-wlan-cp": "Campus WLAN CP 3.2.0 (Mar 2026)", "fbi-cjis": "6.1 (Jun 2026)", "cisa-tic-3": "Security Capabilities Catalog 3.3 (Sep 2026)", "dod-cc-srg": "CSP SRG V1R7 (Jun 2026)", "dodi-8582.01": "Dec 2019", "dodi-5200.48": "Mar 2020", "dod-8140": "DoDD 8140.01 (Oct 2020) + DoDM 8140.03 (Feb 2023)", "dodi-8500.01": "Mar 2014 (Change 1, Oct 2019)", "mco-5239.2": "5239.2B (Nov 2015)", "secnav-5239": "5239.3C (May 2016) + M-5239.3 (Apr 2022)", "doc-ecp": "Version 1.1 (Sep 2022)", "ed-acsd-ocio-004": "Apr 2019 (rev. Jan 2023)", "usda-dr-3575-004": "Nov 2023", "usda-dr-3505-003": "Aug 2026", "usda-dr-3505-005": "Nov 2018", "usda-dm-3505-005": "Nov 2018", "usda-dr-3515-001": "Oct 2011", "usda-dr-3515-002": "Oct 2020", "usda-dr-3515-003": "Jul 2026", "usda-dr-3520-002": "Jul 2019", "usda-dr-3530-004": "Jun 2026", "usda-dr-3530-006": "Jul 2026", "usda-dr-3530-007": "Aug 2024", "usda-dr-3530-008": "May 2026", "usda-dr-3540-004": "May 2023", "usda-dr-3540-005": "Jun 2026", "usda-dr-3545-001": "Sep 2026", "usda-dr-3545-003": "Sep 2021", "usda-dr-3571-001": "Oct 2026", "usda-dr-3575-002": "Jun 2026", "usda-dr-3575-003": "Jul 2022", "usda-dr-3580-004": "Nov 2018", "usda-dr-3580-005": "Nov 2018", "dot-order-1351.37": "Jun 2011", "doc-software-license-mgmt": "Mar 2018", "doc-cui-policy": "Aug 2019", "doc-it-eol-policy": "Jul 2020", "doc-ipv6-policy": "Sep 2021", "doc-it-policy-development": "Nov 2021", "doc-spaa-handbook": "Version 1.1 (Jan 2025)", "dhs-4300b": "4300B.102 v10.1 (Nov 2018)", "cisa-hva-overlay": "Version 2.0 (Jan 2021)", "dhs-4300a-handbook": "Version 12.0 (Nov 2015)", "dafi-17-101": "Feb 2020" };
  for (const [f, issuer, kind] of expect) {
    const k = KNOWN_FAMILIES.find((x) => x.family === f);
    assert.ok(k, f);
    assert.deepEqual([k.issuer, k.kind, k.priority, k.bundled], [issuer, kind, "Optional", BUNDLED_SINCE[f]], f);
  }
  // Catalog entries only (apart from those since bundled): none other claims bundled content, and none overlaps a framework built in elsewhere.
  for (const f of ["nist-sp800-53", "nist-sp800-171", "cmmc", "fedramp", "cnssi-1253", "dhs-4300a-cc", "cms-ars", "doe-o-205.1"]) assert.equal(fams.includes(f), false, f);
});

test("agency-specific catalog entries: VA 6500 split under its old key, new agencies, revisions and items to verify", () => {
  const k = (f: string) => KNOWN_FAMILIES.find((x) => x.family === f)!;
  // Entries since bundled, with the edition bundled; the rest are catalog entries only.
  const AGENCY_BUNDLED: Record<string, string> = { "hud-2400.25": "Rev. 5.0", "gsa-cio-2100.1": "2100.1R (Jun 2026)", "epa-cio-2150.6": "Feb 2024", "doi-375-dm-19": "Mar 2012 (#3941)", "nrc-md-12.5": "Oct 2020 (DT-20-11)", "doj-order-0904": "Nov 2023", "dol-ebsa-cyber": "Sep 2024", "doc-ecp": "Version 1.1 (Sep 2022)", "ed-acsd-ocio-004": "Apr 2019 (rev. Jan 2023)", "usda-dr-3575-004": "Nov 2023", "usda-dr-3505-003": "Aug 2026", "usda-dr-3505-005": "Nov 2018", "usda-dm-3505-005": "Nov 2018", "usda-dr-3515-001": "Oct 2011", "usda-dr-3515-002": "Oct 2020", "usda-dr-3515-003": "Jul 2026", "usda-dr-3520-002": "Jul 2019", "usda-dr-3530-004": "Jun 2026", "usda-dr-3530-006": "Jul 2026", "usda-dr-3530-007": "Aug 2024", "usda-dr-3530-008": "May 2026", "usda-dr-3540-004": "May 2023", "usda-dr-3540-005": "Jun 2026", "usda-dr-3545-001": "Sep 2026", "usda-dr-3545-003": "Sep 2021", "usda-dr-3571-001": "Oct 2026", "usda-dr-3575-002": "Jun 2026", "usda-dr-3575-003": "Jul 2022", "usda-dr-3580-004": "Nov 2018", "usda-dr-3580-005": "Nov 2018", "dot-order-1351.37": "Jun 2011", "doc-software-license-mgmt": "Mar 2018", "doc-cui-policy": "Aug 2019", "doc-it-eol-policy": "Jul 2020", "doc-ipv6-policy": "Sep 2021", "doc-it-policy-development": "Nov 2021", "doc-spaa-handbook": "Version 1.1 (Jan 2025)", "dhs-4300b": "4300B.102 v10.1 (Nov 2018)", "cisa-hva-overlay": "Version 2.0 (Jan 2021)", "dhs-4300a-handbook": "Version 12.0 (Nov 2015)" };
  assert.equal(k("va-6500").title, "VA Enterprise Directive 6500: VA Cybersecurity Program", "the directive keeps the old key, so decisions on it still resolve");
  assert.equal(k("va-handbook-6500").title, "VA Handbook 6500: Risk Management Framework for VA Information Systems");
  assert.equal(k("doe-o205-1").title, "DOE O 205.1D: Department of Energy Cybersecurity Program", "already current: not changed");
  for (const f of ["cisa-hva-overlay", "dhs-4300a-handbook", "dhs-4300b", "va-handbook-6500.6", "hhs-is2p", "doj-order-0904", "nasa-npd-2810", "nasa-its-hbk-2810", "usda-dr-3500", "usda-dr-3575-004", "usda-dr-3580-005", "usda-dr-3580-004", "usda-dr-3575-003", "usda-dr-3575-002", "usda-dr-3571-001", "usda-dr-3545-003", "usda-dr-3545-001", "usda-dr-3540-005", "usda-dr-3540-004", "usda-dr-3530-008", "usda-dr-3530-007", "usda-dr-3530-006", "usda-dr-3530-004", "usda-dr-3520-002", "usda-dr-3515-003", "usda-dr-3515-002", "usda-dr-3515-001", "usda-dm-3505-005", "usda-dr-3505-005", "usda-dr-3505-003",
    "dot-order-1351.37", "dot-cyber-compendium", "doc-ecp", "doc-spaa-handbook", "doc-it-policy-development", "doc-ipv6-policy", "doc-it-eol-policy", "doc-cui-policy", "doc-software-license-mgmt", "doc-itsbp", "doi-375-dm-19", "dol-csh", "dol-ebsa-cyber", "ed-acsd-ocio-004", "ed-it-standards", "hud-2400.25", "gsa-cio-2100.1", "gsa-it-security-guides",
    "epa-cio-2150.6", "epa-cio-2150-p", "nrc-md-12.5"]) assert.ok(k(f) && k(f).bundled === AGENCY_BUNDLED[f], f);
  assert.deepEqual(familiesByIssuer("DOJ").map((x) => x.family), ["doj-order-0904"]);
  assert.deepEqual(familiesByIssuer("DOL").map((x) => [x.family, x.kind]), [["dol-csh", "Agency policy"], ["dol-ebsa-cyber", "Guidance"]]);
  assert.deepEqual(familiesByIssuer("VA").map((x) => x.family), ["va-6500", "va-handbook-6500", "va-handbook-6500.6"]);
  assert.deepEqual(familiesByIssuer("NASA").map((x) => x.family), ["nasa-npr-2810", "nasa-npd-2810", "nasa-its-hbk-2810"]);
  assert.deepEqual([k("nasa-npr-2810").revision, k("hud-2400.25").revision], ["Rev. F", "Rev. 5"]);
  assert.match(k("nasa-npr-2810").verify!, /January 2027/); assert.match(k("treasury-tdp-85-01").verify!, /current/);
  const placeholders = KNOWN_FAMILIES.filter((x) => x.verify?.startsWith("Placeholder"));
  assert.deepEqual(placeholders.map((x) => x.issuer), ["SSA", "OPM", "SBA", "NSF", "USPS", "SEC", "FDIC", "FTC", "FCC"]);
  for (const x of placeholders) assert.match(x.title, /\(to be identified\)$/);
  for (const x of KNOWN_FAMILIES) assert.ok(!x.verify || x.verify.length > 10, x.family);
  for (const f of ["doj-2640.2f", "ed-ocio-01"]) assert.equal(KNOWN_FAMILIES.some((x) => x.family === f), false, f);
});

test("filtering the known profiles by issuer", () => {
  assert.equal(familiesByIssuer("").length, KNOWN_FAMILIES.length);
  assert.deepEqual(familiesByIssuer("CMS").map((k) => k.family), ["cms-is2p2", "cms-mars-e"]);
  assert.deepEqual(familiesByIssuer("USMC").map((k) => k.family), ["mco-5239.2"]);
  assert.ok(familiesByIssuer("DoD").some((k) => k.family === "dod-cmmc-l2-guide"));
  assert.ok(familiesByIssuer("NIST").every((k) => k.issuer === "NIST"));
  assert.deepEqual(familiesByIssuer("Nobody"), []);
});

import { parseControlSheet, parseMappingSheet, MAPPING_CSV_HEAD } from "../src/lib/profiles-core.ts";

test("control sheet: ID and title required, duplicates refused", () => {
  const ok = parseControlSheet([["Control ID", "Title", "Statement", "Owner"], ["AC-ORG-01", "Access reviews", "Quarterly.", "issm.test"], ["", "", "", ""]]);
  assert.deepEqual(ok.errors, []); assert.equal(ok.rows[0].owner, "issm.test");
  assert.match(parseControlSheet([["Name"], ["x"]]).errors[0], /Control ID and Title/);
  const bad = parseControlSheet([["Control ID", "Title"], ["A", "x"], ["a", "y"], ["", "z"]]);
  assert.ok(bad.errors.some((e) => /appears twice/.test(e))); assert.ok(bad.errors.some((e) => /needs a control ID/.test(e)));
});

test("mapping sheet: relationship from the list, rationale always, limitations unless full; the export's columns round-trip", () => {
  const head = MAPPING_CSV_HEAD.slice();
  const row = (rel: string, lim: string, why = "Because.") => ["AC-ORG-01", "t", "ISO-27001", "2022", "A.5.15", rel, why, lim, "High", "Manual", "Accepted", "", ""];
  const ok = parseMappingSheet([head, row("Full", ""), row("partial", "Privileged only.").map((c, j) => (j === 4 ? "A.5.16" : c))]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.rows.map((r) => [r.family, r.req, r.relation, r.confidence]), [["iso-27001", "A.5.15", "Full", "High"], ["iso-27001", "A.5.16", "Partial", "High"]]);
  const bad = parseMappingSheet([head, row("Equivalent", ""), row("Partial", ""), row("Full", "", ""), row("Full", ""), row("Full", "")]);
  assert.ok(bad.errors.some((e) => /Equivalent/.test(e)));
  assert.ok(bad.errors.some((e) => /needs its limitations/.test(e)));
  assert.ok(bad.errors.some((e) => /needs a rationale/.test(e)));
  assert.ok(bad.errors.some((e) => /appears twice/.test(e)));
});

test("NSA CSfC: one catalog entry per capability package or annex, beside the umbrella entry", () => {
  const k = (f: string) => KNOWN_FAMILIES.find((x) => x.family === f)!;
  // Each bundled package or annex, with the edition bundled.
  const CSFC_BUNDLED: Record<string, string> = { "nsa-csfc-wlan-cp": "Campus WLAN CP 3.2.0 (Mar 2026)", "nsa-csfc-eg-annex": "EG Annex 1.2.0 (Mar 2026)", "nsa-csfc-msc-cp": "MSC CP 1.3.0 (Mar 2026)", "nsa-csfc-wids-annex": "WIDS/WIPS Annex 2.0.0 (Mar 2024)", "nsa-csfc-cm-annex": "CM Annex 2.0.0 (Sep 2026)", "nsa-csfc-skm-annex": "SKM Annex 3.0.0 (Mar 2026)", "nsa-csfc-km-annex": "KM Annex 3.0.0 (Mar 2026)", "nsa-csfc-ma-cp": "MA CP 2.8.0 (Mar 2026)", "nsa-csfc-dar-cp": "DAR CP 5.1.0 (Mar 2026)" };
  assert.equal(k("nsa-csfc").bundled, undefined, "the umbrella entry keeps its key and holds no content");
  const csfc = KNOWN_FAMILIES.filter((x) => x.family.startsWith("nsa-csfc-"));
  assert.deepEqual(csfc.map((x) => x.family).sort(), Object.keys(CSFC_BUNDLED).sort());
  for (const x of csfc) assert.deepEqual([x.issuer, x.kind, x.priority, x.bundled], ["NSA", "Agency policy", "Optional", CSFC_BUNDLED[x.family]], x.family);
});
