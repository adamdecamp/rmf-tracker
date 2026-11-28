// Authorization package: manifest, checksums, standalone HTML documents and the index page. Pure; no I/O.
import crypto from "node:crypto";

export type PkgFile = { path: string; data: Buffer; title?: string; group: "Documents" | "Exports" | "OSCAL" | "eMASS" | "Evidence" | "Package" };
export type ManifestEntry = { path: string; bytes: number; sha256: string };

export const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
export const MAX_PACKAGE_BYTES = 500 * 1024 * 1024;

/** Lines in the format of sha256sum, so the receiver can run `sha256sum -c SHA256SUMS.txt` (or Get-FileHash). */
export const sha256sums = (m: ManifestEntry[]) => m.map((e) => `${e.sha256}  ${e.path}`).join("\n") + "\n";

export function manifest(files: PkgFile[]): ManifestEntry[] {
  return files.map((f) => ({ path: f.path, bytes: f.data.length, sha256: sha256(f.data) })).sort((a, b) => a.path.localeCompare(b.path));
}

/** A file name safe on Windows and Unix, keeping the extension. */
export function safeName(name: string, max = 120) {
  const clean = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "_").replace(/\.{2,}/g, "_").replace(/\s+/g, "_").replace(/^\.+/, "").replace(/_+/g, "_");
  if (clean.length <= max) return clean || "file";
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : "";
  return clean.slice(0, max - ext.length) + ext;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Print layout for snapshots: the app chrome is hidden, as when printing; the classification banner stays. */
export const SNAPSHOT_CSS = ".side,.noprint,.steps,.tabs{display:none!important}.shell{display:block!important}main{padding:24px!important;max-width:1100px;margin:0 auto}";

/**
 * Make a rendered app page standalone: drop scripts and preload hints, inline stylesheets (via the given lookup),
 * add the print layout and a source note. Links back into the app are left as text-only anchors.
 */
export function standaloneHtml(html: string, css: (href: string) => string | null, note: string) {
  let out = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*rel="(?:preload|modulepreload|prefetch|dns-prefetch|preconnect)"[^>]*>/gi, "")
    .replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi, (_m, href: string) => { const c = css(href); return c == null ? "" : `<style>${c.replace(/<\/style/gi, "<\\/style")}</style>`; })
    .replace(/<link\b[^>]*href="([^"]+)"[^>]*rel="stylesheet"[^>]*>/gi, (_m, href: string) => { const c = css(href); return c == null ? "" : `<style>${c.replace(/<\/style/gi, "<\\/style")}</style>`; })
    .replace(/\s(?:href)="\/(?!\/)[^"]*"/g, "");
  out = out.replace(/<\/head>/i, `<style>${SNAPSHOT_CSS}</style><meta name="generator" content="RMF Tracker authorization package"></head>`);
  out = out.replace(/<body([^>]*)>/i, `<body$1><div class="noprint-note" style="font:12px system-ui;color:#555;padding:6px 24px;border-bottom:1px solid #ddd">${esc(note)}</div>`);
  return out;
}

export type IndexInfo = { system: string; acronym: string | null; org: string; generatedAt: string; generatedBy: string; banner: string; atoStatus: string; atoExpiration: string | null; revision: string; notes: string[] };

/** The package's cover page: what is inside, with sizes and SHA-256, and how to verify it. */
export function indexHtml(info: IndexInfo, files: PkgFile[], m: ManifestEntry[]) {
  const byPath = new Map(m.map((e) => [e.path, e]));
  const groups = ["Documents", "Exports", "OSCAL", "eMASS", "Evidence"] as const;
  const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const banner = info.banner ? `<div style="background:#007a33;color:#fff;text-align:center;font-weight:700;padding:4px">${esc(info.banner)}</div>` : "";
  const sections = groups.map((g) => {
    const list = files.filter((f) => f.group === g);
    if (!list.length) return "";
    return `<h2>${g}</h2><table><thead><tr><th>File</th><th>Size</th><th>SHA-256</th></tr></thead><tbody>${list.map((f) => {
      const e = byPath.get(f.path)!;
      return `<tr><td><a href="${esc(f.path)}">${esc(f.title ?? f.path)}</a><div class="p">${esc(f.path)}</div></td><td>${kb(e.bytes)}</td><td class="h">${e.sha256}</td></tr>`;
    }).join("")}</tbody></table>`;
  }).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Authorization package: ${esc(info.system)}</title>
<style>body{font:14px/1.45 system-ui,Segoe UI,sans-serif;margin:0;color:#111}main{max-width:1000px;margin:0 auto;padding:24px}h1{margin:0 0 4px}h2{margin-top:28px;border-bottom:1px solid #ccc;padding-bottom:4px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #eee;vertical-align:top}.p{color:#666;font-size:11px}.h{font-family:Consolas,monospace;font-size:11px;word-break:break-all}.m{color:#555}code{background:#f4f4f4;padding:1px 4px}</style></head>
<body>${banner}<main>
<h1>Authorization package</h1>
<p><b>${esc(info.system)}</b>${info.acronym ? ` (${esc(info.acronym)})` : ""} · ${esc(info.org)}</p>
<p class="m">Generated ${esc(info.generatedAt)} by ${esc(info.generatedBy)} from RMF Tracker. Control catalog: ${esc(info.revision)}. Authorization: ${esc(info.atoStatus)}${info.atoExpiration ? `, terminates ${esc(info.atoExpiration)}` : ""}.</p>
${info.notes.map((n) => `<p class="m">${esc(n)}</p>`).join("")}
${sections}
<h2>Verifying this package</h2>
<p><code>manifest.json</code> and <code>SHA256SUMS.txt</code> list every file with its SHA-256. On Linux or macOS run <code>sha256sum -c SHA256SUMS.txt</code> in the unzipped folder. On Windows, compare <code>Get-FileHash -Algorithm SHA256 &lt;file&gt;</code> with the list. The SHA-256 of the ZIP itself is recorded in RMF Tracker's package history and audit log; compare it with the sender through a separate channel.</p>
</main>${banner}</body></html>`;
}
