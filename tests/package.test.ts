import { test } from "node:test";
import assert from "node:assert/strict";
import { manifest, sha256sums, safeName, standaloneHtml, indexHtml, sha256, type PkgFile } from "../src/lib/package-core.ts";

const f = (path: string, data: string, group: PkgFile["group"] = "Exports", title?: string): PkgFile => ({ path, data: Buffer.from(data), group, title });

test("manifest and sha256sum lines", () => {
  const m = manifest([f("b.csv", "b"), f("a.csv", "abc")]);
  assert.deepEqual(m.map((e) => e.path), ["a.csv", "b.csv"]);
  assert.equal(m[0].sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 of abc");
  assert.equal(m[0].bytes, 3);
  assert.equal(sha256sums(m), `${sha256("abc")}  a.csv\n${sha256("b")}  b.csv\n`);
});

test("safe file names", () => {
  assert.equal(safeName("After-Action Report (CP-4).pdf"), "After-Action_Report_CP-4_.pdf");
  assert.equal(safeName("../../etc/passwd"), "_etc_passwd");
  assert.equal(safeName("con:fig?.txt"), "con_fig_.txt");
  const long = safeName("x".repeat(300) + ".docx");
  assert.ok(long.length <= 120 && long.endsWith(".docx"));
});

test("standalone HTML snapshot", () => {
  const page = `<html><head><link rel="stylesheet" href="/_next/static/css/app.css" data-precedence="next"><link rel="preload" href="/x.js" as="script"><script src="/_next/a.js"></script></head><body class="b"><div class="shell"><aside class="side">nav</aside><main><a href="/systems/1/controls/ac-2">AC-2</a><a href="https://nist.gov">NIST</a><script>alert(1)</script></main></div></body></html>`;
  const out = standaloneHtml(page, (h) => (h === "/_next/static/css/app.css" ? ".x{color:red}</style><script>" : null), "Snapshot of the SSP, 2026-11-28.");
  assert.ok(!/<script/i.test(out.replace("<\\/style><script>", "")) || !/<script src|alert\(1\)/.test(out), "scripts removed");
  assert.ok(!out.includes("alert(1)"));
  assert.ok(!out.includes('rel="preload"'));
  assert.match(out, /<style>\.x\{color:red\}<\\\/style><script><\/style>/, "inlined CSS cannot close its style tag");
  assert.match(out, /\.side,\.noprint/);
  assert.match(out, /<a>AC-2<\/a>/, "links into the app no longer point at it");
  assert.match(out, /href="https:\/\/nist\.gov"/, "external links kept");
  assert.match(out, /<body class="b"><div class="noprint-note"[^>]*>Snapshot of the SSP, 2026-11-28\.<\/div>/);
});

test("index page lists files with hashes and escapes text", () => {
  const files = [f("documents/ssp.html", "<html/>", "Documents", "System Security & Privacy Plan"), f("evidence/1-a.pdf", "pdf", "Evidence")];
  const html = indexHtml({ system: "Demo <App>", acronym: "DMA", org: "PMO", generatedAt: "2026-11-28 12:00 UTC", generatedBy: "Test Admin", banner: "CUI", atoStatus: "ATO", atoExpiration: "2029-11-26", revision: "SP 800-53 Rev. 5", notes: ["Includes 1 artifact."] }, files, manifest(files));
  assert.match(html, /Demo &lt;App&gt;/);
  assert.match(html, /System Security &amp; Privacy Plan/);
  assert.match(html, new RegExp(sha256("pdf")));
  assert.equal((html.match(/>CUI</g) ?? []).length, 2, "banner top and bottom");
  assert.match(html, /sha256sum -c SHA256SUMS\.txt/);
});
