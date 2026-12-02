// OSCAL 1.1.2 for framework profile assessments. Pure.
//
// A profile edition becomes an OSCAL catalog (headings as groups, assessable requirements as controls, the original
// identifier kept as the label), and an assessment becomes OSCAL assessment results whose findings point at that
// catalog's controls. Requirement text is included only for openly licensed content.
//
// What RAMP doesn't record is not made up: no assessment method is recorded for a profile result, so observations say
// UNKNOWN; the result as recorded (including partially satisfied and not applicable, which OSCAL's satisfied /
// not-satisfied state can't express) is kept in a RAMP-namespaced property. There is no assessment plan, so import-ap
// points at a placeholder in the same file set, as in RAMP's other assessment results.
//
// Checked against NIST's OSCAL 1.1.2 reference: import-ap and its href are required; a result needs uuid, title,
// description and start (end optional); a control needs id and title; props take name, value and an absolute-URI ns;
// back-matter rlinks need href. And against NIST's metaschema source (oscal_assessment-common, v1.1.2): finding
// target type is "statement-id" or "objective-id" (no others); state is "satisfied" or "not-satisfied" (no others);
// observation method allows EXAMINE, INTERVIEW, TEST and UNKNOWN, the last "for converting historic content" whose
// method can't be identified, as here.

export const OSCAL_VERSION = "1.1.2";
export const RAMP_NS = "https://ramp.invalid/ns/oscal";

/** An OSCAL token (control and group IDs): letters, digits, ".", "-", "_", starting with a letter or "_". */
export function oscalToken(ref: string): string {
  const t = ref.trim().replace(/[^\p{L}\p{N}._-]+/gu, "_");
  return /^[\p{L}_]/u.test(t) ? t : `req-${t}`;
}

type Req = { ref: string; parent_ref: string; title: string; text: string; kind: string };
type Uuid = (...parts: (string | number)[]) => string;

/** Distinct tokens for every requirement (two identifiers that sanitize alike get a numeric suffix). */
export function tokensFor(reqs: Req[]): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<string>();
  for (const r of reqs) {
    let t = oscalToken(r.ref), n = 2;
    while (used.has(t)) t = `${oscalToken(r.ref)}_${n++}`;
    used.add(t); out.set(r.ref, t);
  }
  return out;
}

export function profileCatalog(p: { id: number; title: string; edition: string; publisher: string; source: string; license_note: string; content: string }, reqs: Req[], uuid: Uuid, now: string) {
  const ids = tokensFor(reqs), withText = p.content === "Openly licensed";
  const kids = new Map<string, Req[]>();
  for (const r of reqs) { const k = reqs.some((x) => x.ref === r.parent_ref) ? r.parent_ref : ""; (kids.get(k) ?? kids.set(k, []).get(k)!).push(r); }
  const label = (r: Req) => [{ name: "label", value: r.ref }];
  const control = (r: Req): Record<string, unknown> => {
    const sub = (kids.get(r.ref) ?? []).filter((x) => x.kind !== "Domain");
    return { id: ids.get(r.ref), title: r.title || r.ref, props: label(r),
      // Every control has its statement part, so findings can point at it; the prose only for openly licensed content.
      parts: [{ id: `${ids.get(r.ref)}_smt`, name: "statement", ...(withText && r.text ? { prose: r.text } : {}) }],
      ...(sub.length ? { controls: sub.map(control) } : {}) };
  };
  const group = (r: Req): Record<string, unknown> => {
    const sub = kids.get(r.ref) ?? [];
    const gs = sub.filter((x) => x.kind === "Domain"), cs = sub.filter((x) => x.kind !== "Domain");
    return { id: ids.get(r.ref), title: r.title || r.ref, props: label(r),
      ...(withText && r.text ? { parts: [{ id: `${ids.get(r.ref)}_ovw`, name: "overview", prose: r.text }] } : {}),
      ...(gs.length ? { groups: gs.map(group) } : {}), ...(cs.length ? { controls: cs.map(control) } : {}) };
  };
  const top = kids.get("") ?? [];
  return {
    catalog: {
      uuid: uuid("profile-catalog", p.id),
      metadata: { title: `${p.title} ${p.edition}`, "last-modified": now, version: p.edition, "oscal-version": OSCAL_VERSION,
        ...(p.publisher ? { props: [{ name: "publisher", ns: RAMP_NS, value: p.publisher }] } : {}),
        remarks: [p.source ? `Source: ${p.source}` : "", p.license_note ? `License: ${p.license_note}` : "", withText ? "" : "Requirement text is left out: the content may be licensed. Identifiers and titles only."].filter(Boolean).join("\n") || undefined },
      ...(top.some((r) => r.kind === "Domain") ? { groups: top.filter((r) => r.kind === "Domain").map(group) } : {}),
      ...(top.some((r) => r.kind !== "Domain") ? { controls: top.filter((r) => r.kind !== "Domain").map(control) } : {}),
    },
  };
}

type Result = { req_ref: string; result: string; note: string; justification: string; implementation: string; evidence: string; evidence_ref: string; assessed_at: string | null };

const iso = (d: string | null | undefined, end = false) => (d ? (d.length <= 10 ? `${d}T${end ? "23:59:59" : "00:00:00"}Z` : `${d.replace(" ", "T")}${/Z$/.test(d) ? "" : "Z"}`) : null);

/**
 * Assessment results for one profile assessment. Findings only for requirements with a recorded result (not "Not
 * assessed"); satisfied is "satisfied", every other recorded result "not-satisfied", with the recorded result kept in
 * a property.
 */
export function profileAssessmentResults(a: { id: number; name: string; status: string; type: string; system: string | null; as_of: string | null; period_start: string | null; period_end: string | null; created_at: string; completed_at: string | null; formal_ref: string },
  p: { id: number; title: string; edition: string }, reqs: Req[], results: Result[], standing: string[], uuid: Uuid, now: string, catalogHref: string) {
  const ids = tokensFor(reqs);
  const done = results.filter((r) => r.result !== "Not assessed" && ids.has(r.req_ref));
  const start = iso(a.period_start ?? a.as_of ?? a.created_at.slice(0, 10))!;
  const end = a.status === "Completed" ? iso(a.period_end ?? a.completed_at ?? null, true) : null;
  const prop = (name: string, value: string) => ({ name, ns: RAMP_NS, value });
  // NIST's schema: a property value is non-empty with no leading or trailing space, and observations, findings and an
  // include-controls list hold at least one entry when present.
  const props = (...ps: [string, string | null | undefined][]) => { const out = ps.map(([n, v]) => [n, (v ?? "").trim()] as const).filter(([, v]) => v).map(([n, v]) => prop(n, v)); return out.length ? { props: out } : {}; };
  const scope = reqs.filter((r) => r.kind !== "Domain").map((r) => ({ "control-id": ids.get(r.ref) }));
  return {
    "assessment-results": {
      uuid: uuid("profile-ar", a.id, now),
      metadata: { title: `${a.name}: ${p.title} ${p.edition}`, "last-modified": now, version: now.slice(0, 10), "oscal-version": OSCAL_VERSION,
        props: [prop("assessment-type", a.type), prop("assessment-status", a.status), prop("scope", a.system ?? "Organization"), ...(a.formal_ref ? [prop("formal-reference", a.formal_ref)] : [])],
        remarks: standing.join("\n") },
      "import-ap": { href: `#${uuid("profile-ap", a.id)}` },
      "back-matter": { resources: [{ uuid: uuid("profile-catalog-resource", p.id), title: `${p.title} ${p.edition} (OSCAL catalog of the profile edition)`, rlinks: [{ href: catalogHref, "media-type": "application/oscal.catalog+json" }] }] },
      results: [{
        uuid: uuid("profile-result", a.id), title: a.name, description: `${a.type} assessment against ${p.title} ${p.edition}, ${a.system ?? "organization-wide"}. ${standing[0] ?? ""}`.trim(),
        start, ...(end ? { end } : {}),
        props: [prop("requirements-assessed", String(done.length)), prop("requirements-total", String(results.length))],
        "reviewed-controls": { "control-selections": [scope.length ? { "include-controls": scope } : { "include-all": {} }] },
        ...(done.length ? { observations: done.map((r) => ({
          uuid: uuid("profile-obs", a.id, r.req_ref), title: `${r.req_ref}: ${r.result}`,
          description: [r.note, r.result === "Not applicable" ? r.justification : "", r.evidence_ref ? `Evidence: ${r.evidence_ref}` : ""].filter(Boolean).join(" ") || r.result,
          ...props(["implementation", r.implementation], ["evidence", r.evidence]),
          methods: ["UNKNOWN"], collected: iso(r.assessed_at) ?? start,
        })) } : {}),
        ...(done.length ? { findings: done.map((r) => ({
          uuid: uuid("profile-finding", a.id, r.req_ref), title: `${r.req_ref}: ${r.result}`, description: r.note || r.justification || r.result,
          props: [prop("result", r.result)],
          target: { type: "statement-id", "target-id": `${ids.get(r.req_ref)}_smt`, status: { state: r.result === "Satisfied" ? "satisfied" : "not-satisfied" } },
          "related-observations": [{ "observation-uuid": uuid("profile-obs", a.id, r.req_ref) }],
        })) } : {}),
      }],
    },
  };
}
