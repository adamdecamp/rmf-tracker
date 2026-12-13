// System templates: what is saved, how a saved template is read back, and what applying one would write.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTemplate, parseTemplate, planApply, applyProblem, templateStats, templateProblem, carriesContent, applyMessage, templateTag, parseTemplateTag,
  TEMPLATE_FORMAT, NAME_MAX, DESCRIPTION_MAX, type SourceRow,
} from "../src/lib/system-template-core.ts";

const row = (id: string, o: Partial<SourceRow> = {}): SourceRow => ({
  control_id: id, origin: "baseline", included: 1, tailoring_justification: "", control_type: "System-Specific", inherited_from: null, provider_id: null,
  assess_frequency_days: 365, impl_statement: "", responsible_role: "", param_values: "{}", ...o,
});
const SRC = { rev: "rev5", baseline: "moderate", privacy: true, classification: "Unclassified" };
const ROWS = [
  row("ac-1", { impl_statement: "The ISSO reviews the access control policy annually.", responsible_role: "ISSO", param_values: JSON.stringify({ "ac-01_odp.01": "annually", blank: "  " }) }),
  row("ac-2", { included: 0, tailoring_justification: "No accounts." }),
  row("ac-3", { control_type: "Common", inherited_from: 7 }),
  row("ac-4", { control_type: "Hybrid", provider_id: 3, impl_statement: "   " }),
  row("pt-1", { origin: "privacy", assess_frequency_days: 180 }),
];

test("a template saves the selection, and statements and parameter values only when asked", () => {
  const bare = buildTemplate(SRC, ROWS, { statements: false, params: false });
  assert.equal(bare.format, TEMPLATE_FORMAT);
  assert.equal(carriesContent(bare), false);
  assert.deepEqual(bare.controls[1], { id: "ac-2", origin: "baseline", included: false, tailoring: "No accounts.", type: "System-Specific", inheritedFrom: null, external: false, frequency: 365 });
  assert.equal(bare.controls[3].external, true);
  const full = buildTemplate(SRC, ROWS, { statements: true, params: true });
  assert.equal(full.controls[0].statement, ROWS[0].impl_statement);
  assert.equal(full.controls[0].role, "ISSO");
  assert.deepEqual(full.controls[0].params, { "ac-01_odp.01": "annually" }, "blank values are left out");
  assert.equal(full.controls[3].statement, undefined, "a blank statement is not saved");
  assert.deepEqual(templateStats(full), { controls: 4, tailoredOut: 1, statements: 1, params: 1, inherited: 2 });
  const roleOnly = buildTemplate(SRC, ROWS, { statements: false, params: true });
  assert.equal(roleOnly.controls[0].role, undefined, "the role goes with the statement");
});

test("a saved template reads back the same, and anything else reads as null", () => {
  const t = buildTemplate(SRC, ROWS, { statements: true, params: true });
  assert.deepEqual(parseTemplate(JSON.stringify(t)), t);
  assert.equal(parseTemplate('{"removed":"spillage cleanup"}'), null);
  assert.equal(parseTemplate("not json"), null);
  assert.equal(parseTemplate(null), null);
  assert.equal(parseTemplate(JSON.stringify({ ...t, controls: [{ origin: "x" }] })), null, "a control without an id");
  const odd = parseTemplate(JSON.stringify({ ...t, controls: [{ id: "ac-9", frequency: -3, inheritedFrom: "7", params: { a: 1, b: "x" } }] }))!;
  assert.deepEqual(odd.controls[0], { id: "ac-9", origin: "added", included: true, tailoring: "", type: "System-Specific", inheritedFrom: null, external: false, frequency: 365, params: { b: "x" } });
});

test("a template applies only to an empty selection of the same revision", () => {
  const t = buildTemplate(SRC, ROWS, { statements: false, params: false });
  assert.equal(applyProblem(t, { rev: "rev5", controls: 0 }), null);
  assert.match(applyProblem(t, { rev: "rev5", controls: 3 })!, /already has controls/);
  assert.match(applyProblem(t, { rev: "rev4", controls: 0 })!, /Rev\. 5 system and this system uses Rev\. 4/);
});

test("applying keeps what still holds and names what does not", () => {
  const t = buildTemplate(SRC, [...ROWS, row("ac-1"), row("zz-9"), row("ac-5", { control_type: "Common", inherited_from: 8 })], { statements: true, params: true });
  const catalog = new Set(["ac-1", "ac-2", "ac-3", "ac-4", "ac-5", "pt-1"]);
  const p = planApply(t, { rev: "rev5", catalog, offered: new Map([[7, new Set(["ac-3"])], [8, new Set(["ac-1"])]]), systemId: 20 });
  assert.deepEqual(p.rows.map((r) => r.control_id), ["ac-1", "ac-2", "ac-3", "ac-4", "pt-1", "ac-5"], "a repeated control is written once");
  assert.deepEqual(p.missing, ["zz-9"]);
  assert.deepEqual(p.providerDropped, ["ac-5"], "the provider no longer offers it");
  assert.deepEqual(p.external, ["ac-4"]);
  const ac1 = p.rows[0], ac3 = p.rows[2], ac5 = p.rows[5], pt1 = p.rows[4];
  assert.deepEqual([ac1.copied, ac1.responsible_role, JSON.parse(ac1.param_values)], [true, "ISSO", { "ac-01_odp.01": "annually" }]);
  assert.deepEqual([ac3.inherited_from, ac3.control_type, ac3.copied], [7, "Common", false]);
  assert.deepEqual([ac5.inherited_from, ac5.control_type], [null, "Common"], "the allocation stays, the provider goes");
  assert.deepEqual([pt1.origin, pt1.assess_frequency_days], ["privacy", 180]);
  assert.equal(p.rows[1].included, 0);
  assert.equal(applyMessage(p, "Moderate SaaS"), "Applied the template Moderate SaaS: 6 controls, 1 statement to review. 1 not in the catalog and skipped. 2 inherited control(s) need their provider chosen again.");
  const self = planApply(t, { rev: "rev5", catalog, offered: new Map([[7, new Set(["ac-3"])]]), systemId: 7 });
  assert.ok(self.providerDropped.includes("ac-3"), "a system does not inherit from itself");
});

test("names, descriptions and the copy mark", () => {
  assert.equal(templateProblem("  ", ""), "Give the template a name.");
  assert.match(templateProblem("x".repeat(NAME_MAX + 1), "")!, /name to/);
  assert.match(templateProblem("ok", "x".repeat(DESCRIPTION_MAX + 1))!, /description to/);
  assert.equal(templateProblem("Moderate SaaS", "When to use it."), null);
  assert.equal(templateTag(12), "template:12");
  assert.equal(parseTemplateTag("template:12"), 12);
  for (const bad of ["system:12", "org", "template:0", "template:x", null, undefined]) assert.equal(parseTemplateTag(bad), null);
});
