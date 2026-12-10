import { test } from "node:test";
import assert from "node:assert/strict";
import { normMarking, parseLines, markingProblem, findIndicators, findIndicatorsInText, cklMarkings, embeddedProblem } from "../src/lib/handling-core.ts";

test("markings compare without regard to case or spacing around slashes", () => {
  assert.equal(normMarking(" cui // sp-prvcy "), "CUI//SP-PRVCY");
  assert.equal(normMarking("REL TO  USA,  AUS"), "REL TO USA, AUS");
  assert.deepEqual(parseLines("UNCLASSIFIED\r\n\nCUI\nCUI\nREL TO USA, AUS\n"), ["UNCLASSIFIED", "CUI", "REL TO USA, AUS"], "commas stay inside an entry; blanks and duplicates go");
  assert.throws(() => parseLines("x".repeat(121)), /longer than 120/);
});

test("the boundary: not enforced without a list; unmarked and unlisted markings are refused when it is", () => {
  assert.equal(markingProblem("SECRET", []), null);
  const allowed = ["UNCLASSIFIED", "CUI"];
  assert.equal(markingProblem("cui", allowed), null);
  assert.match(markingProblem("", allowed, "The connector")!, /^The connector has no handling marking\. This instance only holds data marked: UNCLASSIFIED; CUI\.$/);
  assert.match(markingProblem("SECRET//NOFORN", allowed)!, /"SECRET\/\/NOFORN", which is not on this instance's authorized list/);
  assert.match(markingProblem("CUI//SP-PRVCY", allowed)!, /not on this instance's authorized list/, "a more specific marking must be listed itself");
  assert.equal(markingProblem("CUI//REL TO USA,AUS", ["CUI // REL TO USA, AUS"]), null, "spacing after a comma doesn't matter");
  assert.equal(normMarking("rel to usa ,  aus"), "REL TO USA, AUS");
});

test("spillage indicators match whole, case-sensitive terms and report positions, not words", () => {
  const words = ["SECRET", "TOP SECRET", "NOFORN"];
  assert.deepEqual(findIndicators("Banner: TOP SECRET//NOFORN", words), [1, 2, 3]);
  assert.deepEqual(findIndicators("line one\nSECRET//REL TO USA", words), [1], "a term at a line start");
  assert.deepEqual(findIndicators("AWS_SECRET_ACCESS_KEY found; SECRETS manager; secret rotation; client_SECRET", words), [], "parts of names and lower case don't match");
  assert.deepEqual(findIndicators("anything", []), []);
  assert.deepEqual(findIndicators("message: SECRET//NOFORN synthetic", ["SECRET//", "//NOFORN", "TOP SECRET"]), [1, 2], "a term ending or starting in a slash still matches next to letters");
  assert.deepEqual(findIndicators("a.b (c)", ["a.b (c)"]), [1], "terms are matched literally, not as patterns");
  assert.deepEqual(findIndicators("banner: TOP\nSECRET", ["TOP SECRET"]), [1], "a term wrapped onto the next line");
  assert.deepEqual(findIndicators("TOP  SECRET and TOP\u00a0SECRET", ["TOP SECRET"]), [1], "a double or non-breaking space");
  assert.deepEqual(findIndicators("TOPSECRET", ["TOP SECRET"]), [], "the space still needs some white space");
});

const ckl = (marking: string | null, classification: string) => `<?xml version="1.0"?><CHECKLIST><ASSET><ROLE>None</ROLE>${marking == null ? "" : `<MARKING>${marking}</MARKING>`}<HOST_NAME>web01</HOST_NAME></ASSET>
<STIGS><iSTIG><STIG_INFO><SI_DATA><SID_NAME>version</SID_NAME><SID_DATA>1</SID_DATA></SI_DATA>
<SI_DATA><SID_NAME>classification</SID_NAME><SID_DATA>${classification}</SID_DATA></SI_DATA></STIG_INFO></iSTIG></STIGS></CHECKLIST>`;

test("a checklist's own marking and STIG classification must be authorized", () => {
  assert.deepEqual(cklMarkings(ckl("CUI", "UNCLASSIFIED")), { marking: ["CUI"], classification: ["UNCLASSIFIED"] });
  assert.deepEqual(cklMarkings(ckl(null, "UNCLASSIFIED//FOR OFFICIAL USE ONLY")), { marking: [], classification: ["UNCLASSIFIED//FOR OFFICIAL USE ONLY"] });
  const allowed = ["UNCLASSIFIED", "CUI"];
  assert.equal(embeddedProblem("web01.ckl", ckl("CUI", "UNCLASSIFIED"), allowed), null);
  assert.match(embeddedProblem("web01.ckl", ckl("SECRET", "UNCLASSIFIED"), allowed)!, /^web01\.ckl is marked "SECRET"/);
  assert.match(embeddedProblem("web01.ckl", ckl("CUI", "UNCLASSIFIED"), ["CUI"])!, /^A STIG in web01\.ckl is marked "UNCLASSIFIED"/, "lower levels must be listed too");
  assert.equal(embeddedProblem("results.xml", ckl("SECRET", "SECRET"), allowed), null, "only checklists carry their own markings");
  assert.equal(embeddedProblem("web01.ckl", ckl("SECRET", "SECRET"), []), null, "not enforced without a list");
});

test("raw JSON text is screened with escapes decoded", () => {
  const json = JSON.stringify({ message: { text: "Result\nSECRET//NOFORN banner" }, b: "TOP SECRET" }).replace("//", "\\/\\/");
  assert.ok(json.includes("\\nSECRET\\/\\/NOFORN"), "the test text really is escaped");
  assert.deepEqual(findIndicators(json, ["SECRET//"]), [], "the raw text alone hides it");
  assert.deepEqual(findIndicatorsInText(json, ["SECRET//", "TOP SECRET", "NOFORN"]), [1, 2, 3]);
  assert.deepEqual(findIndicatorsInText('{"k":"\\u0053ECRET// x"}', ["SECRET//"]), [1], "unicode escapes");
  assert.deepEqual(findIndicatorsInText('{"path":"C:\\\\new\\\\NOFORN_x"}', ["NOFORN"]), [], "an escaped backslash before n is not a line break, and NOFORN_x is a longer name");
  assert.deepEqual(findIndicatorsInText('{"path":"C:\\\\temp\\\\NOFORN"}', ["NOFORN"]), [1], "a term after an escaped backslash still matches");
});
