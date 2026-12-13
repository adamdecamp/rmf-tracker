import "server-only";
// One ZIP for the C3PAO: the system security plan, the CMMC Assessment Scope, the results with the artifact hash list,
// the assessment process milestones, and every evidence artifact, with a manifest and checksums.
import fs from "node:fs";
import path from "node:path";
import { getSetting, run, UPLOAD_DIR } from "./db";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { fwCsvRows, fwView, FW_FILES, type FwAssessment } from "./frameworks";
import { latestSsp, readSnapshot, buildSnapshot } from "./ssp171";
import { capView } from "./cap";
import { evidenceList } from "./c3pao";
import { csv } from "./table-core";
import { zip } from "./zip";
import { manifest, sha256, sha256sums, safeName, MAX_PACKAGE_BYTES, type PkgFile } from "./package-core";
import { sspHtml, readme } from "./c3pao-package-core";
import { offlineWorkbook } from "./offline-workbook-core";

export function c3paoPackage(u: User, a: FwAssessment, now = new Date()) {
  const s = getSystem(a.system_id)!;
  const v = fwView(a);
  const banner = getSetting("classification_banner") ?? "";
  const stamp = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const withBanner = (rows: string[][]) => Buffer.from(csv([...(banner ? [[banner]] : []), ...rows, ...(banner ? [[banner]] : [])]));
  const files: PkgFile[] = [], notes: string[] = [];

  // The plan the C3PAO assesses: Rev 3 for a Rev 3 assessment, otherwise Rev 2 (the version CMMC assesses).
  const rev = v.t.set === "r3" ? "r3" : "r2";
  const pub = latestSsp(a.system_id, rev);
  if (pub) {
    const { snap, intact } = readSnapshot(pub);
    const tag = safeName(`ssp-${pub.version}`);
    files.push({ path: `ssp/${tag}.json`, title: `${pub.title}, version ${pub.version} (as published)`, group: "Documents", data: Buffer.from(pub.snapshot) });
    if (snap) files.push({ path: `ssp/${tag}.html`, title: `${pub.title}, version ${pub.version}`, group: "Documents", data: Buffer.from(sspHtml(snap, { banner, note: `Version ${pub.version} as published ${pub.published_on}; SHA-256 of the published snapshot ${pub.sha256}. From RAMP, ${stamp}.` })) });
    if (!intact) notes.push(`The published plan's snapshot no longer matches its recorded SHA-256 (${pub.sha256}); check it in RAMP.`);
    notes.push(`System security plan: ${pub.title}, version ${pub.version}, published ${pub.published_on} (SHA-256 ${pub.sha256}).`);
  } else {
    const snap = buildSnapshot(a.system_id, rev, { title: "Working plan (not published)", version: "", published_on: "", approved_by: "" });
    files.push({ path: "ssp/working-plan.html", title: "Working plan (not published)", group: "Documents", data: Buffer.from(sspHtml(snap, { banner, note: `No version of the plan is published; this is the working plan as of ${stamp}.` })) });
    notes.push("No system security plan is published; ssp/working-plan.html is the working plan as it stands. CA.L2-3.12.4 calls for a plan.");
  }

  // The scope as it stands now (the published plan holds the scope as of its publication).
  const now2 = buildSnapshot(a.system_id, rev, { title: "", version: "", published_on: "", approved_by: "" });
  files.push({ path: "scope/assets.csv", title: "Asset categories", group: "Exports", data: withBanner([["Asset", "Kind", "Category", "Specialized asset", "In scope", "In the network diagram", "Treatment or why out of scope"],
    ...now2.scope.assets.map((x) => [x.name, x.kind, x.category, x.specialized, x.in_scope ? "Yes" : "No", x.diagram ? "Yes" : "No", x.note])]) });
  files.push({ path: "scope/service-providers.csv", title: "External service providers", group: "Exports", data: withBanner([["Service", "Vendor", "Cloud service provider", "Handles", "FedRAMP", "Customer responsibility matrix on file", "Treatment"],
    ...now2.providers.map((x) => [x.name, x.vendor ?? "", x.csp ? "Yes" : "No", x.handles, x.fedramp, x.crm ? "Yes" : "No", x.treatment])]) });

  for (const f of FW_FILES) files.push({ path: `results/${f}`, title: f, group: "Exports", data: withBanner(fwCsvRows(a, f, s.name)) });
  files.push({ path: "results/assessment-process.csv", title: "Assessment process milestones", group: "Exports", data: withBanner([["Phase", "Phase status", "Milestone", "Planned", "Done", "Owner", "Note"],
    ...capView(a).flatMap((p) => p.milestones.map((m) => [p.label, p.state, m.label, m.planned_on ?? "", m.done_on ?? "", m.owner, m.note]))]) });

  let total = files.reduce((k, f) => k + f.data.length, 0);
  const ev = evidenceList(a), skipped: string[] = [], evPath = new Map<number, { title: string; path: string }>();
  for (const x of ev) {
    try {
      const data = fs.readFileSync(path.join(UPLOAD_DIR, path.basename(x.stored_name)));
      if (total + data.length > MAX_PACKAGE_BYTES) { skipped.push(`#${x.id} ${x.title}: the package would exceed 500 MB`); continue; }
      if (sha256(data) !== x.sha256) notes.push(`Evidence #${x.id} ${x.title}: its SHA-256 no longer matches the hash recorded at upload.`);
      files.push({ path: `evidence/${x.id}-${safeName(x.filename)}`, title: x.title, group: "Evidence", data });
      evPath.set(x.id, { title: x.title, path: `evidence/${x.id}-${safeName(x.filename)}` });
      total += data.length;
    } catch { skipped.push(`#${x.id} ${x.title}: missing from storage`); }
  }
  notes.push(`${ev.length - skipped.length} of ${ev.length} evidence artifact(s) included.${skipped.length ? ` Left out: ${skipped.join("; ")}.` : ""}`);

  // The offline workbook: record results on site without the app, and import the CSV it saves.
  files.push({ path: "assess/offline-workbook.html", title: "Offline assessment workbook", group: "Documents", data: Buffer.from(offlineWorkbook({
    key: `${getSetting("org_name") ?? ""}:${s.id}:${a.id}`, banner, organization: getSetting("org_name") ?? "", system: `${s.name}${s.acronym ? ` (${s.acronym})` : ""}`,
    assessment: a.name, target: v.t.label, uid: a.assessment_uid, generatedAt: stamp,
    reqs: v.reqs.map((r) => {
      const res = v.res.get(r.id), objs = JSON.parse(res?.objectives ?? "{}") as Record<string, string>;
      return {
        id: r.id, family: r.family, familyTitle: r.familyTitle, title: r.title, text: r.text, examine: r.examine, interview: r.interview, test: r.test,
        objectives: r.objectives.map((o) => ({ id: o.id, text: o.text, result: objs[o.id] ?? "" })),
        result: res?.result ?? "", note: res?.note ?? "", partial: r.partial ? { when: r.partial.when } : null, partialSet: !!res?.partial,
        evidence: (JSON.parse(res?.artifact_ids ?? "[]") as number[]).map((id) => evPath.get(id)).filter((e): e is { title: string; path: string } => !!e),
      };
    }),
  })) });
  const m = manifest(files);
  const by = `${u.display_name} (${u.username}${u.external_org ? `, ${u.external_org}` : ""})`;
  const manifestJson = Buffer.from(JSON.stringify({ format: "rmf-tracker-c3pao-package/1", organization: getSetting("org_name") ?? "", classification_banner: banner || null,
    system: { id: s.id, name: s.name, acronym: s.acronym }, assessment: { id: a.id, name: a.name, target: a.target, scope: a.scope, cage_codes: a.cage_codes, assessment_uid: a.assessment_uid, ssp_ref: a.ssp_ref, status: a.status, outcome: a.outcome, score: a.score },
    generated_at: now.toISOString(), generated_by: by, files: m, notes }, null, 2));
  const read = Buffer.from(readme({ system: `${s.name}${s.acronym ? ` (${s.acronym})` : ""}`, organization: getSetting("org_name") ?? "", assessment: a.name, target: v.t.label, scope: a.scope, cage: a.cage_codes, uid: a.assessment_uid,
    sspRef: a.ssp_ref, status: a.status, result: v.outcome.label, generatedAt: stamp, generatedBy: by, banner, notes, files: m }));
  const extra: PkgFile[] = [{ path: "README.txt", group: "Package", data: read }, { path: "manifest.json", group: "Package", data: manifestJson }];
  const sums: PkgFile = { path: "SHA256SUMS.txt", group: "Package", data: Buffer.from(sha256sums([...m, ...manifest(extra)].sort((x, y) => x.path.localeCompare(y.path)))) };
  const out = [...extra, sums, ...files];
  const body = zip(out.map((f) => ({ name: f.path, data: f.data })), now);
  const hash = sha256(body);
  // package_log.assessment_id names an RMF control assessment; this package's CMMC assessment is in the audit entry.
  run("INSERT INTO package_log(system_id, user_id, sha256, bytes, files, artifacts) VALUES (?,?,?,?,?,?)", s.id, u.id, hash, body.length, out.length, ev.length - skipped.length);
  audit(u, "Exported C3PAO evidence package", { system: s.id, entity: "fw_assessment", id: a.id, details: { sha256: hash, bytes: body.length, files: out.length, evidence: ev.length - skipped.length } });
  const name = `${(s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_${a.target}_${a.id}_c3pao_package_${now.toISOString().slice(0, 10)}.zip`;
  return { body, hash, name, files: out.map((f) => f.path) };
}
