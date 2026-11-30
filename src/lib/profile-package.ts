import "server-only";
import fs from "node:fs";
import path from "node:path";
import { get, getSetting, UPLOAD_DIR } from "./db";
import { audit, canView, type User } from "./auth";
import { csv, bannerCsv } from "./table-core";
import { profile, profileReqs, assessable, profileMappings } from "./profiles";
import { resultsOf, scoreOf, packageStanding, type PAssessment } from "./profile-assess";
import { reusableFor } from "./lib-evidence";
import { findingsForRequirement } from "./lib-findings";
import { zip } from "./zip";
import { manifest, sha256, sha256sums, safeName, MAX_PACKAGE_BYTES, type PkgFile } from "./package-core";

const banner = () => getSetting("classification_banner") || "";
const withBanner = (rows: (string | number | null)[][]) => Buffer.from(bannerCsv(banner(), csv(rows.map((r) => r.map((c) => (c == null ? "" : String(c)))))));

/** The results CSV (without the banner, which each download adds), as exported on its own and inside the package. */
export function resultsCsv(u: User, a: PAssessment) {
  const titles = new Map(profileReqs(a.profile_id).filter(assessable).map((r) => [r.ref, r.title]));
  const sc = scoreOf(a);
  const head = ["Requirement", "Title", "Result", "Implementation", "Evidence", "Evidence Reference", "Evidence Collected", "Remediation", "Not Applicable Because", "Note", "Previously (reference only)", "Assessed By", "Assessed At", "Tool Findings on Mapped Controls (context)"];
  const rows = resultsOf(a.id).map((r) => [r.req_ref, titles.get(r.req_ref) ?? "", r.result, r.implementation, r.evidence, [r.artifact, r.evidence_ref].filter(Boolean).join(" · "), r.evidence_on ?? "", r.remediation, r.justification, r.note, r.previously, r.assessor_name ?? "", r.assessed_at ?? "", findingsForRequirement(u, a.profile_id, r.req_ref, a.system_id).summary.text]);
  const about = [[`${a.name}: ${a.profile} ${a.edition}, ${a.system ?? "Organization"}, ${a.type}, ${a.status}`], [sc.explain]];
  return { text: csv([...about, [], head, ...rows].map((r) => r.map((c) => (c == null ? "" : String(c))))), rows: rows.length };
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
  files.push({ path: "requirements.csv", title: "Requirements in scope (identifiers and titles only)", group: "Exports", data: withBanner([["Requirement", "Title", "Kind"], ...reqs.map((r) => [r.ref, r.title, r.kind])]) });

  // Files attached to results and evidence, hash-checked, from systems the user may see.
  let total = files.reduce((n, f) => n + f.data.length, 0);
  const artifacts: { id: number; path: string | null; title: string; recorded_sha256: string; status: string }[] = [];
  for (const id of [...artIds].sort((x, y) => x - y)) {
    const ar = get<{ id: number; system_id: number; title: string; filename: string; stored_name: string; sha256: string }>("SELECT id, system_id, title, filename, stored_name, sha256 FROM artifacts WHERE id = ?", id);
    if (!ar) { artifacts.push({ id, path: null, title: "", recorded_sha256: "", status: "No longer exists" }); continue; }
    if (!canView(u, ar.system_id)) { artifacts.push({ id, path: null, title: "(on a system you can't see)", recorded_sha256: "", status: "Left out: not visible to the exporter" }); continue; }
    let status = "Included", pth: string | null = `files/${ar.id}-${safeName(ar.filename)}`;
    try {
      const data = fs.readFileSync(path.join(UPLOAD_DIR, path.basename(ar.stored_name)));
      if (total + data.length > MAX_PACKAGE_BYTES) { status = "Left out: the package would exceed 500 MB"; pth = null; }
      else { if (sha256(data) !== ar.sha256) status = "Included, but its SHA-256 no longer matches the hash recorded at upload"; files.push({ path: pth, title: ar.title, group: "Evidence", data }); total += data.length; }
    } catch { status = "Missing from storage"; pth = null; }
    artifacts.push({ id: ar.id, path: pth, title: ar.title, recorded_sha256: ar.sha256, status });
  }
  const odd = artifacts.filter((x) => x.status !== "Included");
  if (artIds.size) notes.push(`${artifacts.filter((x) => x.path).length} of ${artIds.size} attached file(s) included.${odd.length ? ` Check: ${odd.map((x) => `#${x.id} ${x.status}`).join("; ")}.` : ""}`);
  if (evRows.some((r) => String(r[11]).startsWith("No"))) notes.push("Some reused evidence does not fit the assessment period; evidence.csv says why.");

  const stand = packageStanding(a);
  const readme = [
    `ASSESSMENT EVIDENCE PACKAGE${banner() ? `  [${banner()}]` : ""}`, "",
    `Assessment: ${a.name} (#${a.id})`, `Profile: ${p.title} ${p.edition} (${p.kind}; content ${p.content}${p.file_sha256 ? `; imported file SHA-256 ${p.file_sha256}` : ""})`,
    `Scope: ${a.system ?? "Organization"}`, `Dates: ${a.as_of ? `as of ${a.as_of}` : a.period_start ? `${a.period_start} to ${a.period_end ?? "(open)"}` : "none recorded"}`, `Assessor: ${a.assessor || "not recorded"}`,
    `Generated ${now.toISOString().slice(0, 16).replace("T", " ")} UTC by ${u.display_name} (${u.username}) from RAMP.`, "",
    ...stand, "", `Readiness estimate: ${sc.explain}`, "",
    "Contents:", ...files.map((f) => `  ${f.path}  ${f.title ?? ""}`), "  manifest.json  Files, sizes, SHA-256 hashes and attached-file status", "  SHA256SUMS.txt  For sha256sum -c", "",
    ...(notes.length ? ["Notes:", ...notes.map((n) => `  ${n}`), ""] : []),
    "Requirement text is not included because profile content may be licensed; identifiers and titles are.",
  ].join("\r\n");
  files.unshift({ path: "README.txt", title: "What this package is", group: "Package", data: Buffer.from(readme) });

  const m = manifest(files);
  const manifestJson = Buffer.from(JSON.stringify({ format: "ramp-assessment-package/1", assessment: { id: a.id, name: a.name, type: a.type, status: a.status, scope: a.system ?? "Organization", as_of: a.as_of, period_start: a.period_start, period_end: a.period_end, formal_ref: a.formal_ref || null },
    profile: { family: p.family, title: p.title, edition: p.edition, kind: p.kind, content: p.content, file_sha256: p.file_sha256 || null, license_note: p.license_note || null },
    classification_banner: banner() || null, generated_at: now.toISOString(), generated_by: `${u.display_name} (${u.username})`, standing: stand, score: sc.explain, files: m, artifacts, notes }, null, 2));
  const all2: PkgFile[] = [...files, { path: "manifest.json", group: "Package", data: manifestJson }];
  all2.push({ path: "SHA256SUMS.txt", group: "Package", data: Buffer.from(sha256sums(manifest(all2))) });
  const body = zip(all2.map((f) => ({ name: f.path, data: f.data })), now);
  const hash = sha256(body);
  audit(u, "Exported profile assessment package", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { sha256: hash, bytes: body.length, files: all2.length, attached: artifacts.filter((x) => x.path).length } });
  return { body, hash, name: `${safeName(a.name, 60).replace(/\s+/g, "_")}_evidence_package_${now.toISOString().slice(0, 10)}.zip` };
}

