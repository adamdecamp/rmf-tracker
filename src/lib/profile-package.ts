import { isOneOf } from "./guards-core";
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { all, get, getSetting, UPLOAD_DIR } from "./db";
import { audit, canView, type User } from "./auth";
import { csv, bannerCsv } from "./table-core";
import { profile, profileReqs, assessable, profileMappings } from "./profiles";
import { oscalProfileResults, oscalProfileCatalog } from "./profile-oscal";
import { resultsOf, scoreOf, linkedPoams, packageStanding, reviewLog, coverageSplit, gapAnalysis, TOOL_EVIDENCE, type PAssessment, type ReqTech } from "./profile-assess";
import { reusableFor } from "./lib-evidence";
import { findingsForRequirement } from "./lib-findings";
import { zip } from "./zip";
import { xlsx } from "./xlsx";
import { manifest, sha256, sha256sums, safeName, MAX_PACKAGE_BYTES, type PkgFile } from "./package-core";

const banner = () => getSetting("classification_banner") || "";
const withBanner = (rows: (string | number | null)[][]) => Buffer.from(bannerCsv(banner(), csv(rows.map((r) => r.map((c) => (c == null ? "" : String(c)))))));

/** Per requirement: accepted mapping, tool findings (all and open) and accepted tool-produced evidence on its controls. */
export function techFor(u: User, a: PAssessment) {
  const refs = profileReqs(a.profile_id).filter(assessable).map((r) => r.ref);
  const mapped = new Set(all<{ req_ref: string }>("SELECT DISTINCT req_ref FROM lib_mappings WHERE profile_id = ? AND review = 'Accepted'", a.profile_id).map((m) => m.req_ref));
  const tech = new Map<string, ReqTech>();
  for (const ref of refs) {
    if (!mapped.has(ref)) { tech.set(ref, { mapped: false, findings: 0, openFindings: 0, toolEvidence: 0 }); continue; }
    const f = findingsForRequirement(u, a.profile_id, ref, a.system_id).summary;
    const ev = reusableFor(u, a.profile_id, ref, a, a.system_id).filter((e) => isOneOf(TOOL_EVIDENCE, e.kind)).length;
    tech.set(ref, { mapped: true, findings: f.total, openFindings: f.open, toolEvidence: ev });
  }
  return { refs, tech };
}

/** Coverage split and gap analysis for an assessment. */
export function coverageAndGaps(u: User, a: PAssessment) {
  const { refs, tech } = techFor(u, a), rows = resultsOf(a.id);
  return { coverage: coverageSplit(refs, rows.map((r) => ({ ref: r.req_ref, result: r.result })), tech),
    gaps: gapAnalysis(refs, rows.map((r) => ({ ref: r.req_ref, result: r.result, evidence: r.evidence, remediation: r.remediation })), tech), tech };
}

/** The gap analysis as CSV rows (without the banner). */
export function gapsCsv(u: User, a: PAssessment) {
  const titles = new Map(profileReqs(a.profile_id).map((r) => [r.ref, r.title]));
  const { coverage, gaps } = coverageAndGaps(u, a);
  return { text: csv([[`Gap analysis: ${a.name}, ${a.profile} ${a.edition}, ${a.system ?? "Organization"}`], [coverage.explain], [], ["Requirement", "Title", "Result", "Why It Is Listed", "Remediation"], ...gaps.map((g) => [g.ref, titles.get(g.ref) ?? "", g.result, g.reasons.join("; "), g.remediation])]), rows: gaps.length };
}

/** The results table: a few lines about the assessment, the header and one row per requirement. */
export function resultsTable(u: User, a: PAssessment) {
  const titles = new Map(profileReqs(a.profile_id).filter(assessable).map((r) => [r.ref, r.title]));
  const sc = scoreOf(a), poams = linkedPoams(a.id);
  const head = ["Requirement", "Title", "Result", "Implementation", "Evidence", "Evidence Reference", "Evidence Collected", "Remediation", "Not Applicable Because", "Note", "Previously (reference only)", "Assessed By", "Assessed At", "Owner", "Due", "POA&M Item", "Tool Findings on Mapped Controls (context)"];
  const rows = resultsOf(a.id).map((r) => [r.req_ref, titles.get(r.req_ref) ?? "", r.result, r.implementation, r.evidence, [r.artifact, r.evidence_ref].filter(Boolean).join(" · "), r.evidence_on ?? "", r.remediation, r.justification, r.note, r.previously, r.assessor_name ?? "", r.assessed_at ?? "", r.owner_name ?? "", r.due_date ?? "", poams.get(r.req_ref) ? `#${poams.get(r.req_ref)!.poam_id} ${poams.get(r.req_ref)!.status}` : "", findingsForRequirement(u, a.profile_id, r.req_ref, a.system_id).summary.text]);
  const about = [[`${a.name}: ${a.profile} ${a.edition}, ${a.system ?? "Organization"}, ${a.type}, ${a.status}`], [packageStanding(a)[0]], [sc.explain]];
  return { about, head, rows };
}

/** The results CSV (without the banner, which each download adds), as exported on its own and inside the package. */
export function resultsCsv(u: User, a: PAssessment) {
  const t = resultsTable(u, a);
  return { text: csv([...t.about, [], t.head, ...t.rows].map((r) => r.map((c) => (c == null ? "" : String(c))))), rows: t.rows.length };
}

/**
 * The results as an Excel workbook for editing offline: every cell is text, so identifiers such as 1.10 and dates
 * keep their exact form (opening the CSV in Excel can turn 1.10 into 1.1). The first sheet imports back as is.
 */
export function resultsXlsx(u: User, a: PAssessment) {
  const t = resultsTable(u, a);
  const str = (r: unknown[]) => r.map((c) => (c == null ? "" : String(c)));
  const body = xlsx([
    { name: "Results", rows: [t.head, ...t.rows.map(str)], header: 0, widths: [14, 40, 20, 20, 16, 30, 14, 14, 30, 40, 20, 18, 18, 18, 12, 16, 30] },
    { name: "About", rows: [...t.about.map(str), [], ["Edit Result, Implementation, Evidence, Evidence Reference, Evidence Collected, Remediation, Not Applicable Because, Note, Owner and Due on the Results sheet, then import the workbook on the assessment page. Remove a column to keep what is recorded."]] },
  ], new Date(), banner());
  return { body, rows: t.rows.length };
}

/**
 * An assessment evidence package: results, the score's explanation, the accepted mappings used, evidence from the
 * mapped library controls with whether it fits the period, tool findings on those controls, the files attached to
 * results and evidence (only from systems the user can see), the edition's identity, a manifest and SHA-256 sums.
 * Requirement text is left out (only identifiers and titles), since profile content may be licensed.
 */
export function assessmentPackage(u: User, a: PAssessment) {
  const now = new Date(), files: PkgFile[] = [], notes: string[] = [];
  const p = profile(a.profile_id)!;
  const reqs = profileReqs(a.profile_id).filter(assessable), titles = new Map(reqs.map((r) => [r.ref, r.title]));
  const results = resultsOf(a.id), sc = scoreOf(a);

  files.push({ path: "results.csv", title: "Assessment results", group: "Exports", data: Buffer.from(bannerCsv(banner(), resultsCsv(u, a).text)) });

  const inScope = new Set(results.map((r) => r.req_ref));
  const maps = profileMappings(a.profile_id).filter((m) => m.review === "Accepted" && inScope.has(m.req_ref));
  files.push({ path: "mappings.csv", title: "Accepted mappings from library controls", group: "Exports", data: withBanner([
    ["Requirement", "Requirement Title", "Control", "Control Title", "Relationship", "Rationale", "Limitations", "Confidence", "Origin", "Proposed By", "Reviewed By", "Reviewed At"],
    ...maps.map((m) => [m.req_ref, titles.get(m.req_ref) ?? "", m.control_ref, m.control_title, m.relation, m.rationale, m.limitations, m.confidence, m.origin, m.creator, m.reviewer, m.reviewed_at])]) });

  const artIds = new Set<number>();
  const evRows: (string | number | null)[][] = [], tfRows: (string | number | null)[][] = [];
  for (const r of results) {
    if (r.artifact_id) artIds.add(r.artifact_id);
    for (const e of reusableFor(u, a.profile_id, r.req_ref, a, a.system_id)) {
      if (e.artifact_id) artIds.add(e.artifact_id);
      evRows.push([r.req_ref, e.control_ref, e.relation, e.kind, e.title, e.reference, e.source_product, e.system ?? "Organization", e.collected_on, e.valid_until, e.state, e.fit.fits ? "Yes" : `No: ${e.fit.why}`, e.reviewer, e.reviewed_at, e.artifact_id ? `artifact #${e.artifact_id}` : ""]);
    }
    for (const f of findingsForRequirement(u, a.profile_id, r.req_ref, a.system_id).rows)
      tfRows.push([r.req_ref, f.control_ref, f.finding_id, f.title, f.type, f.status, f.severity, f.system ?? "", f.asset ?? "", f.first_seen, f.last_seen, f.note]);
  }
  files.push({ path: "evidence.csv", title: "Evidence from mapped library controls (accepted)", group: "Exports", data: withBanner([
    ["Requirement", "Control", "Relationship", "Kind", "Title", "Reference", "Source Product", "Scope", "Collected", "Valid Until", "State", "Fits The Assessment Period", "Reviewed By", "Reviewed At", "File"], ...evRows]) });
  files.push({ path: "tool-findings.csv", title: "Tool findings on mapped controls (context)", group: "Exports", data: withBanner([
    ["Requirement", "Control", "Finding", "Title", "Type", "Status", "Severity", "System", "Asset", "First Seen", "Last Seen", "Link Note"], ...tfRows]) });
  files.push({ path: "gaps.csv", title: "Gap analysis", group: "Exports", data: Buffer.from(bannerCsv(banner(), gapsCsv(u, a).text)) });
  files.push({ path: "requirements.csv", title: "Requirements in scope (identifiers and titles only)", group: "Exports", data: withBanner([["Requirement", "Title", "Kind"], ...reqs.map((r) => [r.ref, r.title, r.kind])]) });

  // Files attached to results and evidence, hash-checked, from systems the user may see.
  let total = files.reduce((n, f) => n + f.data.length, 0);
  const artifacts: { id: number; path: string | null; title: string; recorded_sha256: string; status: string }[] = [];
  for (const id of [...artIds].sort((x, y) => x - y)) {
    const ar = get<{ id: number; system_id: number; title: string; filename: string; stored_name: string; sha256: string }>("SELECT id, system_id, title, filename, stored_name, sha256 FROM artifacts WHERE id = ?", id);
    if (!ar) { artifacts.push({ id, path: null, title: "", recorded_sha256: "", status: "No longer exists" }); continue; }
    // Not listed at all: even a placeholder would tell that a file on another system exists.
    if (!canView(u, ar.system_id)) continue;
    let status = "Included", pth: string | null = `files/${ar.id}-${safeName(ar.filename)}`;
    try {
      const data = fs.readFileSync(path.join(UPLOAD_DIR, path.basename(ar.stored_name)));
      if (total + data.length > MAX_PACKAGE_BYTES) { status = "Left out: the package would exceed 500 MB"; pth = null; }
      else { if (sha256(data) !== ar.sha256) status = "Included, but its SHA-256 no longer matches the hash recorded at upload"; files.push({ path: pth, title: ar.title, group: "Evidence", data }); total += data.length; }
    } catch { status = "Missing from storage"; pth = null; }
    artifacts.push({ id: ar.id, path: pth, title: ar.title, recorded_sha256: ar.sha256, status });
  }
  const odd = artifacts.filter((x) => x.status !== "Included");
  if (artifacts.length) notes.push(`${artifacts.filter((x) => x.path).length} of ${artifacts.length} attached file(s) included.${odd.length ? ` Check: ${odd.map((x) => `#${x.id} ${x.status}`).join("; ")}.` : ""}`);
  if (evRows.some((r) => String(r[11]).startsWith("No"))) notes.push("Some reused evidence does not fit the assessment period; evidence.csv says why.");

  files.push({ path: "oscal/assessment-results.json", title: "OSCAL 1.1.2 assessment results (validate with oscal-cli before submitting)", group: "OSCAL", data: Buffer.from(JSON.stringify(oscalProfileResults(a), null, 2)) });
  files.push({ path: "oscal/profile-catalog.json", title: "The profile edition as an OSCAL 1.1.2 catalog (identifiers and titles; text only for openly licensed content)", group: "OSCAL", data: Buffer.from(JSON.stringify(oscalProfileCatalog(a.profile_id), null, 2)) });
  const steps = reviewLog(a.id);
  if (steps.length) files.push({ path: "review-history.csv", title: "Every review step: submitted, returned (with its note), approved, completed, reopened", group: "Exports", data: withBanner([["When", "Step", "Who", "Rule", "Note"], ...steps.map((x) => [x.at, x.action, x.who ?? "", x.rule ?? "", x.note])]) });

  const stand = packageStanding(a);
  const readme = [
    `ASSESSMENT EVIDENCE PACKAGE${banner() ? `  [${banner()}]` : ""}`, "",
    `Assessment: ${a.name} (#${a.id})`, `Profile: ${p.title} ${p.edition} (${p.kind}; content ${p.content}${p.file_sha256 ? `; imported file SHA-256 ${p.file_sha256}` : ""})`,
    `Scope: ${a.system ?? "Organization"}`, `Dates: ${a.as_of ? `as of ${a.as_of}` : a.period_start ? `${a.period_start} to ${a.period_end ?? "(open)"}` : "none recorded"}`, `Assessor: ${a.assessor || "not recorded"}`,
    `Generated ${now.toISOString().slice(0, 16).replace("T", " ")} UTC by ${u.display_name} (${u.username}) from RAMP.`, "",
    ...stand, "", `Readiness estimate: ${sc.explain}`, "", coverageAndGaps(u, a).coverage.explain, "",
    "Contents:", ...files.map((f) => `  ${f.path}  ${f.title ?? ""}`), "  manifest.json  Files, sizes, SHA-256 hashes and attached-file status", "  SHA256SUMS.txt  For sha256sum -c", "",
    ...(notes.length ? ["Notes:", ...notes.map((n) => `  ${n}`), ""] : []),
    "Requirement text is not included because profile content may be licensed; identifiers and titles are.",
  ].join("\r\n");
  files.unshift({ path: "README.txt", title: "What this package is", group: "Package", data: Buffer.from(readme) });

  const m = manifest(files);
  const manifestJson = Buffer.from(JSON.stringify({ format: "ramp-assessment-package/1", assessment: { id: a.id, name: a.name, type: a.type, status: a.status, scope: a.system ?? "Organization", as_of: a.as_of, period_start: a.period_start, period_end: a.period_end, formal_ref: a.formal_ref || null },
    profile: { family: p.family, title: p.title, edition: p.edition, kind: p.kind, content: p.content, ...(p.bench_product ? { benchmark: { product: p.bench_product, version: p.bench_version, profile: p.bench_profile } } : {}), file_sha256: p.file_sha256 || null, license_note: p.license_note || null },
    classification_banner: banner() || null, generated_at: now.toISOString(), generated_by: `${u.display_name} (${u.username})`, standing: stand, score: sc.explain, files: m, artifacts, notes }, null, 2));
  const all2: PkgFile[] = [...files, { path: "manifest.json", group: "Package", data: manifestJson }];
  all2.push({ path: "SHA256SUMS.txt", group: "Package", data: Buffer.from(sha256sums(manifest(all2))) });
  const body = zip(all2.map((f) => ({ name: f.path, data: f.data })), now);
  const hash = sha256(body);
  audit(u, "Exported profile assessment package", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { sha256: hash, bytes: body.length, files: all2.length, attached: artifacts.filter((x) => x.path).length } });
  return { body, hash, name: `${safeName(a.name, 60).replace(/\s+/g, "_")}_evidence_package_${now.toISOString().slice(0, 10)}.zip` };
}

