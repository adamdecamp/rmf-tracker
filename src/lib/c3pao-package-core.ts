// The C3PAO evidence package (c3pao-package.ts): the SSP as a readable page, and the README. Pure; no I/O.

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Snap = {
  framework?: string; title?: string; version?: string; published_on?: string; approved_by?: string; organization?: string;
  system?: { name?: string; acronym?: string; description?: string; boundary?: string; environment?: string };
  scope?: { level?: number | null; summary?: string };
  requirements?: { id: string; family?: string; title?: string; text?: string; status?: string; statement?: string; responsible?: string; provided_by?: string; provider?: string; planned_date?: string; odps?: { id: string; value: string }[] }[];
};

/** A plain, self-contained page of a plan snapshot, with the classification banner at top and bottom. */
export function sspHtml(snap: Snap, o: { banner: string; note: string }) {
  const b = o.banner ? `<div class="banner">${esc(o.banner)}</div>` : "";
  const rows = (snap.requirements ?? []).map((r) => `<tr><td class="mono">${esc(r.id)}</td><td><b>${esc(r.title)}</b> ${esc(r.text)}${r.odps?.length ? `<div class="mut">${r.odps.map((x) => `${esc(x.id)}: ${esc(x.value || "not set")}`).join("<br>")}</div>` : ""}</td><td>${esc(r.status)}${r.planned_date ? `<div class="mut">planned ${esc(r.planned_date)}</div>` : ""}</td><td class="pre">${esc(r.statement)}</td><td>${esc(r.responsible)}${r.provided_by ? `<div class="mut">${esc(r.provided_by)}${r.provider ? `: ${esc(r.provider)}` : ""}</div>` : ""}</td></tr>`).join("\n");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(snap.title || "System security plan")}</title><style>
body{font:13px/1.4 system-ui,sans-serif;margin:24px auto;max-width:1100px;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 6px;vertical-align:top;text-align:left}
.mono{font-family:ui-monospace,monospace;white-space:nowrap}.mut{color:#555;font-size:12px}.pre{white-space:pre-wrap}.banner{background:#0a7d2c;color:#fff;text-align:center;font-weight:600;padding:3px}
</style></head><body>${b}<p class="mut">${esc(o.note)}</p>
<h1>${esc(snap.title || "System security plan")}</h1>
<p>${esc(snap.framework)}${snap.version ? ` · version ${esc(snap.version)}` : ""}${snap.published_on ? ` · published ${esc(snap.published_on)}` : ""}${snap.approved_by ? ` · approved by ${esc(snap.approved_by)}` : ""}</p>
<h2>System</h2><p><b>${esc(snap.system?.name)}</b>${snap.system?.acronym ? ` (${esc(snap.system.acronym)})` : ""}, ${esc(snap.organization)}</p>
<p class="pre">${esc(snap.system?.description)}</p>${snap.system?.boundary ? `<h3>Boundary</h3><p class="pre">${esc(snap.system.boundary)}</p>` : ""}${snap.system?.environment ? `<h3>Environment</h3><p class="pre">${esc(snap.system.environment)}</p>` : ""}
${snap.scope?.summary ? `<h2>CMMC scope</h2><p>${snap.scope.level ? `Level ${esc(snap.scope.level)} rules. ` : ""}${esc(snap.scope.summary)}</p>` : ""}
<h2>Requirements</h2><table><thead><tr><th>Requirement</th><th>Text</th><th>Status</th><th>Implementation</th><th>Responsible</th></tr></thead><tbody>
${rows}
</tbody></table>${b}</body></html>`;
}

export type ReadmeInfo = {
  system: string; organization: string; assessment: string; target: string; scope: string; cage: string; uid: string; sspRef: string; status: string; result: string;
  generatedAt: string; generatedBy: string; banner: string; notes: string[]; files: { path: string; bytes: number }[];
};

/** README.txt: what the package holds and how to check it. */
export function readme(x: ReadmeInfo) {
  const lines = [
    ...(x.banner ? [x.banner, ""] : []),
    `C3PAO evidence package: ${x.assessment}`,
    "",
    `Organization: ${x.organization}`, `System: ${x.system}`, `Assessment: ${x.target}`, `Status: ${x.status}; result so far: ${x.result}`,
    `CMMC Assessment Scope: ${x.scope || "not recorded"}`, `CAGE codes: ${x.cage || "not recorded"}`, `Assessment unique identifier: ${x.uid || "not recorded"}`, `System security plan: ${x.sspRef || "not recorded"}`,
    `Generated ${x.generatedAt} by ${x.generatedBy} in RAMP.`,
    "",
    "Contents:",
    "  ssp/        the system security plan: the latest published version as recorded (JSON, with its SHA-256 in manifest.json) and as a page",
    "  scope/      the CMMC Assessment Scope: each asset's category, and the external service providers",
    "  results/    the results, the objective results, the artifact hash list (SHA-256), and the assessment process milestones",
    "  evidence/   every artifact linked as evidence, named <artifact number>-<file name>",
    "  assess/     offline-workbook.html: open it in a browser to record results and notes without the app; it saves a CSV to import on the assessment",
    "  manifest.json and SHA256SUMS.txt: every file's size and SHA-256. Check them with `sha256sum -c SHA256SUMS.txt` (or Get-FileHash on Windows).",
    "",
    ...(x.notes.length ? ["Notes:", ...x.notes.map((n) => `  - ${n}`), ""] : []),
    `Files (${x.files.length}):`,
    ...x.files.map((f) => `  ${f.path} (${f.bytes} bytes)`),
    ...(x.banner ? ["", x.banner] : []),
  ];
  return lines.join("\r\n") + "\r\n";
}
