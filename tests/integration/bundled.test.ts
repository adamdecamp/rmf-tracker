import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { bundledProfiles, bundledReferences, loadBundled, profileReqs, saveLibControl } from "../../src/lib/profiles.ts";
import { suggestionsFor } from "../../src/lib/map-suggest.ts";
import { user } from "./fixtures.ts";

test("bundled profiles load through the ordinary import, once, by administrators only", () => {
  const admin = user({ admin: true }), viewer = user();
  const b = bundledProfiles();
  assert.deepEqual(b.map((x) => [x.family, x.edition, x.intact]), [["nist-csf", "2.0", true], ["owasp-asvs", "5.0.0", true], ["dhs-4300a", "13.3", true], ["nist-sp800-146", "May 2012", true], ["nist-sp800-172", "Feb 2021", true], ["nist-sp800-172a", "Mar 2022", true], ["nist-ssdf", "1.1", true], ["nist-sp800-137a", "May 2020", true], ["nist-sp800-190", "Sep 2017", true], ["nist-sp800-210", "Jul 2020", true], ["nist-sp800-161", "Rev. 1 Upd. 1", true], ["dod-cmmc-l2-guide", "2.13", true], ["dod-cmmc-l1-guide", "2.13", true], ["doe-c2m2", "2.1", true], ["doe-o205-1", "205.1D", true], ["nnsa-sd205-1", "Jul 2017", true], ["nist-ai-rmf", "1.0", true], ["hipaa-security-rule", "Nov 2020", true], ["cui-32cfr2002", "Dec 2016", true], ["nispom-32cfr117", "Aug 2021", true], ["dfars-252.204-7012", "May 2024", true], ["glba-safeguards", "FTC May 2024", true], ["section-508", "Mar 2018", true], ["irs-pub-1075", "Rev. 11-2021", true], ["eu-gdpr", "2016/679", true], ["eu-nis2", "2022/2555", true], ["eu-dora", "2022/2554", true], ["dos-12-fam-600", "CT:DS-449", true], ["army-ar-25-2", "Apr 2019 (rev. Feb 2023)", true], ["va-6500", "Sep 2026", true], ["nasa-npr-2810", "Rev. F (Change 1)", true], ["cms-is2p2", "Reviewed Jul 2026", true], ["eo-14028", "May 2021 (as issued)", true], ["omb-m-22-09", "Jan 2022", true], ["omb-a-130", "Jul 2016", true], ["hud-2400.25", "Rev. 5.0", true], ["gsa-cio-2100.1", "2100.1R (Jun 2026)", true], ["epa-cio-2150.6", "Feb 2024", true], ["doi-375-dm-19", "Mar 2012 (#3941)", true], ["nrc-md-12.5", "Oct 2020 (DT-20-11)", true], ["doj-order-0904", "Nov 2023", true], ["nsa-csfc-ma-cp", "MA CP 2.8.0 (Mar 2026)", true], ["nsa-csfc-dar-cp", "DAR CP 5.1.0 (Mar 2026)", true], ["nsa-csfc-km-annex", "KM Annex 3.0.0 (Mar 2026)", true], ["nsa-csfc-skm-annex", "SKM Annex 3.0.0 (Mar 2026)", true], ["nsa-csfc-cm-annex", "CM Annex 2.0.0 (Sep 2026)", true], ["nsa-csfc-wids-annex", "WIDS/WIPS Annex 2.0.0 (Mar 2024)", true], ["nsa-csfc-msc-cp", "MSC CP 1.3.0 (Mar 2026)", true], ["nsa-csfc-eg-annex", "EG Annex 1.2.0 (Mar 2026)", true], ["nsa-csfc-wlan-cp", "Campus WLAN CP 3.2.0 (Mar 2026)", true], ["fbi-cjis", "6.1 (Jun 2026)", true], ["cisa-tic-3", "Security Capabilities Catalog 3.3 (Sep 2026)", true], ["dod-cc-srg", "CSP SRG V1R7 (Jun 2026)", true], ["dodi-8582.01", "Dec 2019", true], ["dodi-5200.48", "Mar 2020", true], ["dod-8140", "DoDD 8140.01 (Oct 2020) + DoDM 8140.03 (Feb 2023)", true], ["dodi-8500.01", "Mar 2014 (Change 1, Oct 2019)", true], ["dol-ebsa-cyber", "Sep 2024", true], ["mco-5239.2", "5239.2B (Nov 2015)", true], ["secnav-5239", "5239.3C (May 2016) + M-5239.3 (Apr 2022)", true], ["doc-ecp", "Version 1.1 (Sep 2022)", true], ["ed-acsd-ocio-004", "Apr 2019 (rev. Jan 2023)", true], ["usda-dr-3575-004", "Nov 2023", true], ["usda-dr-3505-003", "Aug 2026", true], ["usda-dr-3505-005", "Nov 2018", true], ["usda-dm-3505-005", "Nov 2018", true], ["usda-dr-3515-001", "Oct 2011", true], ["usda-dr-3515-002", "Oct 2020", true], ["usda-dr-3515-003", "Jul 2026", true], ["usda-dr-3520-002", "Jul 2019", true], ["usda-dr-3530-004", "Jun 2026", true], ["usda-dr-3530-006", "Jul 2026", true], ["usda-dr-3530-007", "Aug 2024", true], ["usda-dr-3530-008", "May 2026", true], ["usda-dr-3540-004", "May 2023", true], ["usda-dr-3540-005", "Jun 2026", true], ["usda-dr-3545-001", "Sep 2026", true], ["usda-dr-3545-003", "Sep 2021", true], ["usda-dr-3571-001", "Oct 2026", true], ["usda-dr-3575-002", "Jun 2026", true], ["usda-dr-3575-003", "Jul 2022", true], ["usda-dr-3580-004", "Nov 2018", true], ["usda-dr-3580-005", "Nov 2018", true], ["dot-order-1351.37", "Jun 2011", true], ["doc-software-license-mgmt", "Mar 2018", true], ["doc-cui-policy", "Aug 2019", true], ["doc-it-eol-policy", "Jul 2020", true], ["doc-ipv6-policy", "Sep 2021", true], ["doc-it-policy-development", "Nov 2021", true], ["doc-spaa-handbook", "Version 1.1 (Jan 2025)", true], ["dhs-4300b", "4300B.102 v10.1 (Nov 2018)", true], ["cisa-hva-overlay", "Version 2.0 (Jan 2021)", true], ["dhs-4300a-handbook", "Version 12.0 (Nov 2015)", true], ["dafi-17-101", "Feb 2020", true]]);
  assert.throws(() => loadBundled(viewer, "nist-csf", "2.0"), /Only an administrator/);
  const r = loadBundled(admin, "nist-csf", "2.0");
  assert.equal(profileReqs(r.id).filter((x) => x.kind === "Requirement").length, 106);
  const p = get<{ content: string; source: string; license_note: string; file_sha256: string }>("SELECT content, source, license_note, file_sha256 FROM profiles WHERE id = ?", r.id)!;
  assert.equal(p.content, "Openly licensed"); assert.match(p.source, /^Bundled with RAMP\. NIST CPRT export/); assert.equal(p.file_sha256, b[0].sha256);
  assert.throws(() => loadBundled(admin, "nist-csf", "2.0"), /already in the library/);
  assert.throws(() => loadBundled(admin, "pci-dss", "4.0.1"), /isn't bundled/);
  assert.equal(profileReqs(loadBundled(admin, "owasp-asvs", "5.0.0").id).filter((x) => x.kind === "Requirement").length, 345);
  const dhs = loadBundled(admin, "dhs-4300a", "13.3");
  assert.equal(profileReqs(dhs.id).filter((x) => x.kind === "Requirement").length, 188);
  const d = get<{ kind: string; source: string }>("SELECT kind, source FROM profiles WHERE id = ?", dhs.id)!;
  assert.equal(d.kind, "Agency policy");
  const sp = loadBundled(admin, "nist-sp800-146", "May 2012");
  assert.equal(profileReqs(sp.id).filter((x) => x.kind === "Requirement").length, 54);
  const s = get<{ kind: string; source: string }>("SELECT kind, source FROM profiles WHERE id = ?", sp.id)!;
  assert.equal(s.kind, "Guidance"); assert.match(s.source, /not a control baseline/, "the caveat travels with the loaded profile");
  assert.match(d.source, /Version 13\.3/); assert.match(d.source, /working file/, "DHS's caveat travels with the loaded profile");
});

test("CSF 2.0 suggestions include NIST's informative references to SP 800-53, matched to controls that cite them", () => {
  const admin = user({ admin: true });
  assert.equal(bundledReferences()[0].intact, true); assert.equal(bundledReferences()[0].pairs.length, 740); assert.equal(bundledReferences()[0].rows.length, 6323);
  const pid = get<{ id: number }>("SELECT id FROM profiles WHERE family = 'nist-csf' AND edition = '2.0'")?.id ?? loadBundled(admin, "nist-csf", "2.0").id;
  saveLibControl(admin, null, { ref: "TEST-REF-1", title: "TEST mission statement", statement: "TEST: implements PM-11.", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-REF-1'")!.id;
  const s = suggestionsFor(pid).filter((x) => x.control_id === cid && x.source === "Reference mapping");
  assert.ok(s.some((x) => x.req_ref === "GV.OC-01"), "NIST lists PM-11 for GV.OC-01");
  assert.ok(s.every((x) => x.relation === "Supporting" && /NIST's CSF 2.0 informative references lists SP 800-53 PM-11/.test(x.basis)));
});

test("crosswalk: an accepted ISO/IEC 27001:2022 mapping suggests the same control for the CSF 2.0 Subcategories that list it, and back", async () => {
  const { importProfile, addMapping, reviewMapping } = await import("../../src/lib/profiles.ts");
  const { profileReferences } = await import("../../src/lib/map-suggest.ts");
  const admin = user({ admin: true }), reviewer = user({ admin: true });
  const csfId = get<{ id: number }>("SELECT id FROM profiles WHERE family = 'nist-csf' AND edition = '2.0'")?.id ?? loadBundled(admin, "nist-csf", "2.0").id;
  const iso = importProfile(admin, { family: "iso-27001", title: "TEST ISO/IEC 27001", publisher: "TEST", edition: "2022", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "iso.csv", data: Buffer.from("ID,Parent,Title,Text,Type\nA.5,,Organizational,,Domain\nA.5.1,A.5,TEST policies,TEST,Requirement\nA.5.15,A.5,TEST access control,TEST,Requirement\n4.1,,TEST context,TEST,Requirement\n") });
  saveLibControl(admin, null, { ref: "TEST-XW-1", title: "TEST access control policy", statement: "TEST", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-XW-1'")!.id;
  addMapping(admin, { control_id: cid, profile_id: iso.id, req_ref: "A.5.15", relation: "Full", rationale: "TEST", limitations: "", confidence: "High" });
  const mid = get<{ id: number }>("SELECT id FROM lib_mappings WHERE control_id = ? AND profile_id = ?", cid, iso.id)!.id;
  // Not accepted yet: nothing carries.
  assert.equal(suggestionsFor(csfId).some((x) => x.control_id === cid && /Through/.test(x.basis)), false);
  reviewMapping(reviewer, mid, "Accepted", "");
  const listing = bundledReferences()[0].rows.filter((r) => r.source === "ISO/IEC 27001:2022" && /\b5\.15\b/.test(r.ref)).map((r) => r.sub);
  assert.ok(listing.length > 0, "NIST lists Annex A 5.15 for some Subcategory");
  const s = suggestionsFor(csfId).filter((x) => x.control_id === cid && x.source === "Reference mapping");
  assert.deepEqual([...new Set(s.map((x) => x.req_ref))].sort(), [...new Set(listing)].sort());
  assert.ok(s.every((x) => x.confidence === "Medium" && /accepted mapping to TEST ISO\/IEC 27001 2022 A\.5\.15/.test(x.basis)));
  // And back: accepted on a CSF Subcategory, suggested for the ISO requirement NIST lists there.
  addMapping(admin, { control_id: cid, profile_id: csfId, req_ref: listing[0], relation: "Partial", rationale: "TEST", limitations: "TEST", confidence: "Medium" });
  reviewMapping(reviewer, get<{ id: number }>("SELECT id FROM lib_mappings WHERE control_id = ? AND profile_id = ?", cid, csfId)!.id, "Accepted", "");
  saveLibControl(admin, null, { ref: "TEST-XW-2", title: "TEST other", statement: "TEST", owner_id: null, status: "Active" });
  const refs = profileReferences({ id: iso.id, family: "iso-27001", edition: "2022" })!;
  assert.equal(refs.kind, "listing"); assert.ok(refs.by.get("A.5.15")![0].refs.includes(listing[0]));
  const csfRefs = profileReferences({ id: csfId, family: "nist-csf", edition: "2.0" })!;
  assert.equal(csfRefs.kind, "listed"); assert.ok(csfRefs.by.get("GV.OC-01")!.some((g) => g.source === "SP 800-53 Rev 5.2.0" && g.refs.includes("PM-11")));
});

test("SP 800-172 suggestions come from NIST's mapping to SP 800-53 Rev. 5.1.0, matched to controls that cite it", () => {
  const admin = user({ admin: true });
  const r = bundledReferences().find((x) => x.family === "nist-sp800-172")!;
  assert.equal(r.intact, true); assert.equal(r.rows.length, 103); assert.equal(r.pairs.length, 103, "Rev. 5.1.0 references count as 800-53");
  const pid = loadBundled(admin, "nist-sp800-172", "Feb 2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 35);
  saveLibControl(admin, null, { ref: "TEST-172-1", title: "TEST dual authorization", statement: "TEST: implements AC-3(2).", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-172-1'")!.id;
  const s = suggestionsFor(pid).filter((x) => x.control_id === cid && x.source === "Reference mapping");
  assert.ok(s.some((x) => x.req_ref === "3.1.1e" && /NIST's SP 800-172 mapping to SP 800-53 lists SP 800-53 AC-3\(2\)/.test(x.basis)));
});

test("SSDF 1.1 loads with its 42 tasks, and a control citing SA-15 is suggested for PO.1.1 through NIST's references", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nist-ssdf", "1.1").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 42);
  saveLibControl(admin, null, { ref: "TEST-SSDF-1", title: "TEST development process", statement: "TEST: implements SA-15.", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-SSDF-1'")!.id;
  assert.ok(suggestionsFor(pid).some((x) => x.control_id === cid && x.req_ref === "PO.1.1" && x.source === "Reference mapping"));
});

test("SP 800-137A loads its 128 assessment elements as a verification standard", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nist-sp800-137a", "May 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 128);
  assert.equal(get<{ kind: string }>("SELECT kind FROM profiles WHERE id = ?", pid)!.kind, "Verification standard");
});

test("SP 800-161 Rev. 1 loads its 307 controls, and a control citing SC-18 is suggested for SC-18(2) through its 800-53 IDs", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nist-sp800-161", "Rev. 1 Upd. 1").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 307);
  saveLibControl(admin, null, { ref: "TEST-161-1", title: "TEST mobile code", statement: "TEST: implements SC-18(2).", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-161-1'")!.id;
  const s = suggestionsFor(pid).filter((x) => x.control_id === cid && x.source === "Reference mapping");
  assert.ok(s.some((x) => x.req_ref === "SC-18(2)" && /lists SP 800-53 SC-18\(2\) for SC-18\(2\)/.test(x.basis)));
});

test("SP 800-172A loads its 35 assessment procedures as a verification standard", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nist-sp800-172a", "Mar 2022").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 35);
  assert.equal(get<{ kind: string }>("SELECT kind FROM profiles WHERE id = ?", pid)!.kind, "Verification standard");
});

test("the DoD CMMC Level 2 Assessment Guide loads as guidance, under the CMMC Level 2 IDs", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dod-cmmc-l2-guide", "2.13").id;
  const reqs = profileReqs(pid).filter((x) => x.kind === "Requirement");
  assert.equal(reqs.length, 110);
  assert.ok(reqs.some((x) => x.ref === "SI.L2-3.14.7"));
  assert.equal(get<{ kind: string }>("SELECT kind FROM profiles WHERE id = ?", pid)!.kind, "Guidance");
});

test("the DoD CMMC Level 1 Assessment Guide loads its 15 requirements", () => {
  const pid = loadBundled(user({ admin: true }), "dod-cmmc-l1-guide", "2.13").id;
  assert.deepEqual(profileReqs(pid).filter((x) => x.kind === "Requirement").map((x) => x.ref).slice(0, 2), ["AC.L1-b.1.i", "AC.L1-b.1.ii"]);
});

test("C2M2 2.1 loads its 356 practices", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doe-c2m2", "2.1").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 356);
});

test("DOE O 205.1D loads its 158 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doe-o205-1", "205.1D").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 158);
});

test("NNSA SD 205.1 loads its 94 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nnsa-sd205-1", "Jul 2017").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 94);
});

test("NIST AI RMF 1.0 loads its 72 subcategories", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nist-ai-rmf", "1.0").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 72);
});

test("HIPAA Security Rule loads its 89 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "hipaa-security-rule", "Nov 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 89);
});

test("CUI Program (32 CFR 2002) loads its 244 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "cui-32cfr2002", "Dec 2016").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 244);
});

test("NISPOM (32 CFR 117) loads its 1101 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nispom-32cfr117", "Aug 2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 1101);
});

test("DFARS 252.204-7012 loads its 30 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dfars-252.204-7012", "May 2024").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 30);
});

test("FTC Safeguards Rule (16 CFR 314) loads its 52 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "glba-safeguards", "FTC May 2024").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 52);
});

test("Section 508 standards loads its 143 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "section-508", "Mar 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 143);
});

test("IRS Publication 1075 loads its 376 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "irs-pub-1075", "Rev. 11-2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 376);
});

test("EU GDPR loads its 388 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "eu-gdpr", "2016/679").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 388);
});

test("EU NIS2 Directive loads its 198 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "eu-nis2", "2022/2555").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 198);
});

test("EU DORA loads its 266 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "eu-dora", "2022/2554").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 266);
});

test("12 FAM 600 loads its 169 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dos-12-fam-600", "CT:DS-449").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 169);
});

test("AR 25-2 loads its 345 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "army-ar-25-2", "Apr 2019 (rev. Feb 2023)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 345);
});

test("VA Directive 6500 loads its 340 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "va-6500", "Sep 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 340);
});

test("NPR 2810.1F loads its 178 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nasa-npr-2810", "Rev. F (Change 1)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 178);
});

test("CMS IS2P2 loads its 264 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "cms-is2p2", "Reviewed Jul 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 264);
});

test("EO 14028 loads its 132 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "eo-14028", "May 2021 (as issued)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 132);
});

test("OMB M-22-09 loads its 43 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "omb-m-22-09", "Jan 2022").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 43);
});

test("OMB A-130 loads its 372 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "omb-a-130", "Jul 2016").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 372);
});

test("HUD 2400.25 loads its 100 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "hud-2400.25", "Rev. 5.0").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 100);
});

test("GSA CIO 2100.1R loads its 595 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "gsa-cio-2100.1", "2100.1R (Jun 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 595);
});

test("EPA CIO 2150.6 loads its 10 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "epa-cio-2150.6", "Feb 2024").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 10);
});

test("DOI 375 DM 19 loads its 30 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doi-375-dm-19", "Mar 2012 (#3941)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 30);
});

test("NRC MD 12.5 loads its 658 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nrc-md-12.5", "Oct 2020 (DT-20-11)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 658);
});

test("DOJ Order 0904 loads its 205 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doj-order-0904", "Nov 2023").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 205);
});

test("CSfC MA CP 2.8.0 loads its 415 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-ma-cp", "MA CP 2.8.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 415);
});

test("CSfC DAR CP 5.1.0 loads its 165 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-dar-cp", "DAR CP 5.1.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 165);
});

test("CSfC KM Annex 3.0.0 loads its 117 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-km-annex", "KM Annex 3.0.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 117);
});

test("CSfC Symmetric KM Annex 3.0.0 loads its 51 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-skm-annex", "SKM Annex 3.0.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 51);
});

test("CSfC CM Annex 2.0.0 loads its 253 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-cm-annex", "CM Annex 2.0.0 (Sep 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 253);
});

test("CSfC WIDS/WIPS Annex 2.0.0 loads its 111 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-wids-annex", "WIDS/WIPS Annex 2.0.0 (Mar 2024)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 111);
});

test("CSfC MSC CP 1.3.0 loads its 214 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-msc-cp", "MSC CP 1.3.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 214);
});

test("CSfC EG Annex 1.2.0 loads its 73 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-eg-annex", "EG Annex 1.2.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 73);
});

test("CSfC Campus WLAN CP 3.2.0 loads its 332 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "nsa-csfc-wlan-cp", "Campus WLAN CP 3.2.0 (Mar 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 332);
});

test("CJIS Security Policy 6.1 loads its 327 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "fbi-cjis", "6.1 (Jun 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 327);
});

test("TIC 3.0 Security Capabilities Catalog 3.3 loads its 116 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "cisa-tic-3", "Security Capabilities Catalog 3.3 (Sep 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 116);
});

test("DoD Cloud Computing SRG (CSP SRG V1R7) loads its 148 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dod-cc-srg", "CSP SRG V1R7 (Jun 2026)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 148);
});

test("DoDI 8582.01 (Dec 2019) loads its 33 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dodi-8582.01", "Dec 2019").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 33);
});

test("DoDI 5200.48 (Mar 2020) loads its 148 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dodi-5200.48", "Mar 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 148);
});

test("DoD 8140 series (DoDD 8140.01 Oct 2020, DoDM 8140.03 Feb 2023) loads its 188 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dod-8140", "DoDD 8140.01 (Oct 2020) + DoDM 8140.03 (Feb 2023)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 188);
});

test("DoDI 8500.01 (Mar 2014, Change 1 Oct 2019) loads its 302 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dodi-8500.01", "Mar 2014 (Change 1, Oct 2019)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 302);
});

test("EBSA Cybersecurity Program Best Practices (2024) loads its 12 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dol-ebsa-cyber", "Sep 2024").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 12);
});

test("MCO 5239.2B (Nov 2015) loads its 216 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "mco-5239.2", "5239.2B (Nov 2015)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 216);
});

test("SECNAVINST 5239.3C (2016) + SECNAV M-5239.3 (2022) loads its 264 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "secnav-5239", "5239.3C (May 2016) + M-5239.3 (Apr 2022)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 264);
});

test("DOC Enterprise Cybersecurity Policy 1.1 (2022) loads its 132 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-ecp", "Version 1.1 (Sep 2022)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 132);
});

test("ED Cybersecurity Policy ACSD-OCIO-004 (2019, rev. 2023) loads its 154 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "ed-acsd-ocio-004", "Apr 2019 (rev. Jan 2023)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 154);
});

test("USDA DR 3575-004 Information Technology Security Baselines and Security Control Tailoring (2023) loads its 193 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3575-004", "Nov 2023").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 193);
});

test("USDA DR 3505-003 Access Control for Information and Information Systems (2026) loads its 215 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3505-003", "Aug 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 215);
});

test("USDA DR 3505-005 Cybersecurity Incident Management (2018) loads its 197 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3505-005", "Nov 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 197);
});

test("USDA DM 3505-005 Cybersecurity Incident Management Procedures (2018) loads its 251 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dm-3505-005", "Nov 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 251);
});

test("USDA DR 3515-001 Use of Web Measurement and Customization Technologies (2011) loads its 47 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3515-001", "Oct 2011").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 47);
});

test("USDA DR 3515-002 Privacy Policy and Compliance for Personally Identifiable Information (PII) (2020) loads its 91 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3515-002", "Oct 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 91);
});

test("USDA DR 3515-003 Social Security Number Collection, Use, and Display Reduction (2026) loads its 64 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3515-003", "Jul 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 64);
});

test("USDA DR 3520-002 Configuration Management (2019) loads its 206 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3520-002", "Jul 2019").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 206);
});

test("USDA DR 3530-004 Firewall Security (2026) loads its 48 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3530-004", "Jun 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 48);
});

test("USDA DR 3530-006 Scanning and Remediation of Configuration and Patch Vulnerabilities (2026) loads its 152 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3530-006", "Jul 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 152);
});

test("USDA DR 3530-007 Encryption Security and Public Key Infrastructure (2024) loads its 101 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3530-007", "Aug 2024").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 101);
});

test("USDA DR 3530-008 Mainframe Security (2026) loads its 54 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3530-008", "May 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 54);
});

test("USDA DR 3540-004 Information and Communication Technology (ICT) Supply Chain Risk Management (SCRM) (2023) loads its 71 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3540-004", "May 2023").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 71);
});

test("USDA DR 3540-005 Cybersecurity Risk Management Framework (2026) loads its 163 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3540-005", "Jun 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 163);
});

test("USDA DR 3545-001 Information Security Awareness (ISA) Program (2026) loads its 65 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3545-001", "Sep 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 65);
});

test("USDA DR 3545-003 Suitability Requirements Permitting Personnel Access to Information Systems (2021) loads its 124 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3545-003", "Sep 2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 124);
});

test("USDA DR 3571-001 Information System Contingency and Disaster Recovery Planning (2026) loads its 145 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3571-001", "Oct 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 145);
});

test("USDA DR 3575-002 System and Information Integrity (2026) loads its 106 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3575-002", "Jun 2026").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 106);
});

test("USDA DR 3575-003 Information Systems Log Retention Requirements (2022) loads its 74 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3575-003", "Jul 2022").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 74);
});

test("USDA DR 3580-004 Securing Remote Access to USDA Information Systems and Client Devices (2018) loads its 196 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3580-004", "Nov 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 196);
});

test("USDA DR 3580-005 Securing Client Devices for International Travel (2018) loads its 113 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "usda-dr-3580-005", "Nov 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 113);
});

test("DOT Order 1351.37 Departmental Cybersecurity Policy (2011) loads its 385 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dot-order-1351.37", "Jun 2011").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 385);
});

test("DOC Software License Management Policy (2018) loads its 40 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-software-license-mgmt", "Mar 2018").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 40);
});

test("DOC Controlled Unclassified Information (CUI) Policy (2019) loads its 40 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-cui-policy", "Aug 2019").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 40);
});

test("DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy (2020) loads its 9 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-it-eol-policy", "Jul 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 9);
});

test("DOC Internet Protocol Version 6 (IPv6) Policy (2021) loads its 13 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-ipv6-policy", "Sep 2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 13);
});

test("DOC IT Policy Development Policy (2021) loads its 106 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-it-policy-development", "Nov 2021").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 106);
});

test("DOC SPA&A Handbook 1.1 (2025) loads its 60 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "doc-spaa-handbook", "Version 1.1 (Jan 2025)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 60);
});

test("DHS 4300B.102 NSS Control Guidance v10.1 (2018) loads its 553 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dhs-4300b", "4300B.102 v10.1 (Nov 2018)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 553);
});

test("CISA HVA Control Overlay 2.0 (2021) loads its 126 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "cisa-hva-overlay", "Version 2.0 (Jan 2021)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 126);
});

test("DHS 4300A Sensitive Systems Handbook v12.0 (2015) loads its 208 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dhs-4300a-handbook", "Version 12.0 (Nov 2015)").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 208);
});

test("AFI 17-101 (Feb 2020) loads its 267 requirements", () => {
  const admin = user({ admin: true });
  const pid = loadBundled(admin, "dafi-17-101", "Feb 2020").id;
  assert.equal(profileReqs(pid).filter((x) => x.kind === "Requirement").length, 267);
});
