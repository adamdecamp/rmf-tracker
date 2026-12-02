import fs from "node:fs";
import path from "node:path";
import { currentUser, canView, audit } from "@/lib/auth";
import { all, run, getSetting, UPLOAD_DIR } from "@/lib/db";
import { getSystem } from "@/lib/systems";
import { revName } from "@/lib/rev";
import { csvExport, CSV_EXPORTS } from "@/lib/exports";
import { enabledModules, linkOff } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
import { oscalSsp, oscalPoam, oscalAssessmentResults, oscalEmpty } from "@/lib/oscal";
import { emassPoamWorkbook, emassTestWorkbook } from "@/lib/emass";
import { zip } from "@/lib/zip";
import { manifest, sha256, sha256sums, safeName, standaloneHtml, indexHtml, MAX_PACKAGE_BYTES, type PkgFile } from "@/lib/package-core";

export const dynamic = "force-dynamic";

/** The app itself, reached on loopback: the same in development and behind the built-in TLS front. */
const INTERNAL = () => `http://127.0.0.1:${process.env.PORT || 3100}`;

const CSV_TITLES: Record<string, string> = {
  "controls.csv": "Control status (SCTM)", "poam.csv": "POA&M", "stigs.csv": "STIG findings", "scans.csv": "Vulnerability scan findings", "ppsm.csv": "PPSM registry",
  "interconnections.csv": "Interconnections", "crypto.csv": "Cryptographic inventory", "ia-products.csv": "IA products and NIAP evaluation", "sanitization.csv": "Media sanitization log", "maintenance.csv": "Maintenance log", "maintenance-personnel.csv": "Authorized maintenance personnel", "certificates.csv": "PKI certificates", "facilities.csv": "Facilities and their approvals",
  "directives.csv": "Security directives and this system's responses", "hardware.csv": "Hardware baseline", "software.csv": "Software baseline", "zt.csv": "Zero Trust activity roll-up", "fedramp-rules.csv": "FedRAMP 2026 rules for the certification profile", "accreditation.csv": "Accreditation program workflows",
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  const s = getSystem(Number(id));
  if (!s || !canView(u, s.id)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const withArtifacts = q.get("artifacts") !== "0";
  const aid = Number(q.get("assessment")) || null;
  const now = new Date(), stamp = now.toISOString().slice(0, 16).replace("T", " ") + " UTC", day = now.toISOString().slice(0, 10);
  const files: PkgFile[] = [];
  const notes: string[] = [];

  // Printable documents, rendered by the app as this user and made standalone.
  const cookie = req.headers.get("cookie") ?? "";
  const cssCache = new Map<string, string | null>();
  const docs: [string, string, string][] = [
    ["documents/categorization.html", `/systems/${s.id}/reports/categorization`, "Security Categorization"],
    ["documents/ssp.html", `/systems/${s.id}/reports/ssp`, "System Security and Privacy Plan"],
    ["documents/sap.html", `/systems/${s.id}/reports/sap${aid ? `?assessment=${aid}` : ""}`, aid ? `Security Assessment Plan (assessment #${aid})` : "Security Assessment Plan (latest assessment)"],
    ["documents/sar.html", `/systems/${s.id}/reports/sar${aid ? `?assessment=${aid}` : ""}`, aid ? `Security Assessment Report (assessment #${aid})` : "Security Assessment Report (latest assessment)"],
    ["documents/rar.html", `/systems/${s.id}/reports/rar`, "Risk Assessment Report"],
    ["documents/contingency-plan-summary.html", `/systems/${s.id}/reports/cp`, "Information System Contingency Plan Summary"],
    ["documents/poam.html", `/systems/${s.id}/reports/poam`, "Plan of Action and Milestones"],
    ["documents/pta-pia.html", `/systems/${s.id}/reports/pia`, "Privacy Threshold Analysis / Privacy Impact Assessment"],
  ];
  // One agreement summary per connection still in place (CA-3).
  for (const ic of all<{ id: number; name: string }>("SELECT id, name FROM interconnections WHERE system_id = ? AND status <> 'Disconnected' ORDER BY name", s.id))
    docs.push([`documents/interconnections/${ic.id}-${safeName(ic.name)}.html`, `/systems/${s.id}/reports/isa?ic=${ic.id}`, `Interconnection Agreement Summary: ${ic.name}`]);
  // Security impact analyses of significant changes (flagged for reauthorization or High impact), not rejected (CM-4).
  for (const ch of all<{ id: number; title: string }>("SELECT id, title FROM change_requests WHERE system_id = ? AND (reauth_required = 1 OR security_impact = 'High') AND status <> 'Rejected' ORDER BY id", s.id))
    docs.push([`documents/changes/${ch.id}-${safeName(ch.title)}.html`, `/systems/${s.id}/reports/sia?change=${ch.id}`, `Security Impact Analysis: change #${ch.id}, ${ch.title}`]);
  // Turned-off modules' documents and exports stay out of the package.
  const mods = enabledModules();
  for (const [p, url, title] of docs.filter(([, url]) => !linkOff(url, mods))) {
    try {
      const r = await fetch(INTERNAL() + url, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(120_000) });
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const hrefs = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)].map((m) => m[0].match(/href="([^"]+)"/)?.[1]).filter((h): h is string => !!h && h.startsWith("/"));
      for (const h of hrefs) if (!cssCache.has(h)) { const c = await fetch(INTERNAL() + h, { signal: AbortSignal.timeout(30_000) }).catch(() => null); cssCache.set(h, c?.ok ? await c.text() : null); }
      files.push({ path: p, title, group: "Documents", data: Buffer.from(standaloneHtml(html, (h) => cssCache.get(h) ?? null, `${title}: snapshot from RAMP, ${stamp}. Part of an authorization package; see index.html.`)) });
    } catch (e) { notes.push(`${title} could not be rendered (${e instanceof Error ? e.message : e}); open it in RAMP under Reports.`); }
  }

  for (const f of CSV_EXPORTS.filter((f) => !linkOff(`/export/${f}`, mods) && (f !== "accreditation.csv" || activePrograms().length > 0))) { const body = csvExport(s, f); if (body != null) files.push({ path: `exports/${f}`, title: CSV_TITLES[f] ?? f, group: "Exports", data: Buffer.from(body) }); }
  for (const [kind, p, title, fn] of [["ssp", "oscal/ssp.json", "OSCAL system security plan", oscalSsp], ["poam", "oscal/poam.json", "OSCAL plan of action and milestones", oscalPoam], ["ar", "oscal/assessment-results.json", "OSCAL assessment results", oscalAssessmentResults]] as const) {
    const empty = oscalEmpty(s, kind);
    if (empty) notes.push(empty); else files.push({ path: p, title, group: "OSCAL", data: Buffer.from(JSON.stringify(fn(s), null, 2)) });
  }
  files.push({ path: "emass/poam.xlsx", title: "eMASS POA&M import workbook", group: "eMASS", data: emassPoamWorkbook(s, "navy") });
  files.push({ path: "emass/test-results.xlsx", title: "eMASS control test results workbook", group: "eMASS", data: emassTestWorkbook(s, aid ?? undefined) });

  const arts = all<{ id: number; title: string; category: string; filename: string; stored_name: string; sha256: string; size: number; control_id: string | null; uploaded_at: string }>("SELECT * FROM artifacts WHERE system_id = ? ORDER BY id", s.id);
  const artifactInfo: { id: number; path: string | null; title: string; category: string; control: string | null; uploaded: string; recorded_sha256: string; status: string }[] = [];
  if (withArtifacts) {
    let total = files.reduce((a, f) => a + f.data.length, 0);
    for (const a of arts) {
      const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
      let status = "Included", p: string | null = `evidence/${a.id}-${safeName(a.filename)}`;
      try {
        const data = fs.readFileSync(file);
        if (total + data.length > MAX_PACKAGE_BYTES) { status = "Left out: the package would exceed 500 MB"; p = null; }
        else {
          if (sha256(data) !== a.sha256) status = "Included, but its SHA-256 no longer matches the hash recorded at upload";
          files.push({ path: p!, title: a.title, group: "Evidence", data });
          total += data.length;
        }
      } catch { status = "Missing from storage"; p = null; }
      artifactInfo.push({ id: a.id, path: p, title: a.title, category: a.category, control: a.control_id, uploaded: a.uploaded_at, recorded_sha256: a.sha256, status });
    }
    const bad = artifactInfo.filter((a) => a.status !== "Included");
    notes.push(`${artifactInfo.filter((a) => a.path).length} of ${arts.length} evidence artifact(s) included.${bad.length ? ` Check: ${bad.map((a) => `#${a.id} ${a.title}: ${a.status}`).join("; ")}.` : ""}`);
  } else if (arts.length) notes.push(`${arts.length} evidence artifact(s) were left out at the sender's choice; they are listed in manifest.json.`);
  if (!withArtifacts) for (const a of arts) artifactInfo.push({ id: a.id, path: null, title: a.title, category: a.category, control: a.control_id, uploaded: a.uploaded_at, recorded_sha256: a.sha256, status: "Not included" });

  const banner = getSetting("classification_banner") ?? "";
  const m = manifest(files);
  const info = { system: s.name, acronym: s.acronym, org: getSetting("org_name") ?? "", generatedAt: stamp, generatedBy: `${u.display_name} (${u.username})`, banner, atoStatus: s.ato_status, atoExpiration: s.ato_expiration, revision: revName(s.control_rev), notes };
  const manifestJson = JSON.stringify({ format: "rmf-tracker-authorization-package/1", system: { id: s.id, name: s.name, acronym: s.acronym, revision: s.control_rev, ato_status: s.ato_status, ato_expiration: s.ato_expiration }, organization: info.org, classification_banner: banner || null,
    generated_at: now.toISOString(), generated_by: info.generatedBy, assessment: aid, files: m, artifacts: artifactInfo, notes }, null, 2);
  const extra: PkgFile[] = [
    { path: "index.html", group: "Package", data: Buffer.from(indexHtml(info, files, m)) },
    { path: "manifest.json", group: "Package", data: Buffer.from(manifestJson) },
    { path: "SHA256SUMS.txt", group: "Package", data: Buffer.from(sha256sums([...m, ...manifest([{ path: "index.html", group: "Package", data: Buffer.from(indexHtml(info, files, m)) }, { path: "manifest.json", group: "Package", data: Buffer.from(manifestJson) }])])) },
  ];
  const all2 = [...extra, ...files];
  const body = zip(all2.map((f) => ({ name: f.path, data: f.data })), now);
  const zipHash = sha256(body);
  run("INSERT INTO package_log(system_id, user_id, sha256, bytes, files, artifacts, assessment_id) VALUES (?,?,?,?,?,?,?)", s.id, u.id, zipHash, body.length, all2.length, withArtifacts ? artifactInfo.filter((a) => a.path).length : 0, aid);
  audit(u, "Exported authorization package", { system: s.id, details: { sha256: zipHash, bytes: body.length, files: all2.length, artifacts: withArtifacts, assessment: aid } });
  const tag = (s.acronym || s.name).replace(/[^A-Za-z0-9._-]+/g, "_");
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${tag}_authorization_package_${day}.zip"`, "Cache-Control": "private, no-store", "X-Package-SHA256": zipHash },
  });
}
