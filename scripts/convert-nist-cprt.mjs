// Rebuilds bundled NIST profiles in data/profiles from NIST's CPRT exports (the Cybersecurity and Privacy Reference
// Tool, https://csrc.nist.gov/projects/cprt), one publication at a time:
//   node scripts/convert-nist-cprt.mjs <publication> <export.json> data/profiles
// where <publication> is one of the keys below, and the export is NIST's JSON download of that publication:
//   https://csrc.nist.gov/extensions/nudp/services/json/nudp/framework/version/<CPRT id>/export/json?element=all
// Output is RAMP's profile import sheet (ID, Parent, Title, Text, Type) and, where NIST maps the requirements to
// SP 800-53, a reference sheet (requirement, source, identifier) like the CSF 2.0 informative references. Text is
// NIST's, unchanged. After rebuilding, update the SHA-256 values in data/profiles/manifest.json; a test checks them.
import fs from "node:fs";

const [, , pub, file, out] = process.argv;
const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (head, rows) => [head, ...rows.map((r) => r.map((c) => q(String(c ?? ""))).join(","))].join("\r\n") + "\r\n";
// "3.14.2e" sorts after "3.2.1e": compare the numbers.
const byNum = (a, b) => { const x = a.match(/\d+/g).map(Number), y = b.match(/\d+/g).map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };
const SP53 = { SP_800_53_5_1_0: "SP 800-53 Rev 5.1.0" };

const PUBS = {
  // SP 800-172 (February 2021): the 14 SP 800-171 families as headings where they have enhanced requirements (NIST
  // lists four with none: 3.3, 3.7, 3.8, 3.10), and the 35 enhanced security requirements, with their bracketed
  // organization-defined parameters as NIST writes them. Discussions, adversary effects and the cyber resiliency
  // tables are left out. References: NIST's SP 800-53 Rev. 5.1.0 controls for each requirement.
  "sp800-172": {
    cprt: "SP_800_172_1_0_0", csv: "nist-sp800-172.csv", refs: "nist-sp800-172-references.csv", refHead: "SP 800-172 requirement,Source,Reference",
    build(E, R) {
      const reqs = E.filter((x) => x.element_type === "security_requirement").sort((a, b) => byNum(a.element_identifier, b.element_identifier));
      const fams = E.filter((x) => x.element_type === "family" && reqs.some((r) => r.element_identifier.startsWith(`${x.element_identifier}.`)))
        .sort((a, b) => byNum(a.element_identifier, b.element_identifier));
      const rows = [];
      for (const f of fams) {
        rows.push([f.element_identifier, "", f.title, "", "Domain"]);
        for (const r of reqs.filter((r) => r.element_identifier.startsWith(`${f.element_identifier}.`))) rows.push([r.element_identifier, f.element_identifier, "", r.text, "Requirement"]);
      }
      const ids = new Set(reqs.map((r) => r.element_identifier));
      const refs = R.filter((r) => r.relationship_identifier === "external_reference" && SP53[r.dest_doc_identifier] && ids.has(r.source_element_identifier))
        .map((r) => [r.source_element_identifier, SP53[r.dest_doc_identifier], r.dest_element_identifier]);
      return { rows, refs, summary: `${fams.length} families, ${reqs.length} enhanced security requirements, ${refs.length} SP 800-53 references` };
    },
  },
  // SP 800-218, the Secure Software Development Framework (SSDF) Version 1.1 (February 2022): the four practice
  // groups and 19 practices as headings (with NIST's statement of each), and the 42 tasks as requirements. NIST's
  // notional implementation examples are left out. References: every reference NIST lists for a task, one row per
  // source (BSIMM, OWASP SAMM, EO 14028 …, as NIST abbreviates them), with the SP 800-53 Rev. 5.1.0 controls one
  // per row so they can be matched.
  "sp800-218": {
    cprt: "SP_800_218_1_1_0", csv: "nist-sp800-218-1.1.csv", refs: "nist-sp800-218-1.1-references.csv", refHead: "SSDF task,Source,Reference",
    build(E, R) {
      // NIST's order: PO, PS, PW, RV, then by number (PW.4.4 follows PW.4.2; NIST withdrew PW.4.3 and others in 1.1).
      const ORDER = ["PO", "PS", "PW", "RV"];
      const of = (t) => E.filter((x) => x.element_type === t);
      const groups = of("group").sort((a, b) => ORDER.indexOf(a.element_identifier) - ORDER.indexOf(b.element_identifier));
      const practices = of("practice").sort((a, b) => byNum(a.element_identifier, b.element_identifier)), tasks = of("task").sort((a, b) => byNum(a.element_identifier, b.element_identifier));
      const rows = [];
      for (const g of groups) {
        rows.push([g.element_identifier, "", g.title, g.text, "Domain"]);
        for (const p of practices.filter((p) => p.element_identifier.startsWith(`${g.element_identifier}.`))) {
          rows.push([p.element_identifier, g.element_identifier, p.title, p.text, "Domain"]);
          for (const t of tasks.filter((t) => t.element_identifier.startsWith(`${p.element_identifier}.`))) rows.push([t.element_identifier, p.element_identifier, "", t.text, "Requirement"]);
        }
      }
      const items = new Map(E.filter((x) => x.element_type === "ref_item").map((x) => [x.element_identifier, x]));
      const refs = [];
      for (const r of R.filter((r) => r.relationship_identifier === "external_reference" && items.has(r.dest_element_identifier))) {
        const it = items.get(r.dest_element_identifier);
        if (it.title === "SP80053") {
          for (const c of R.filter((c) => c.source_element_identifier === it.element_identifier && c.relationship_identifier === "reference" && SP53[c.dest_doc_identifier]))
            refs.push([r.source_element_identifier, SP53[c.dest_doc_identifier], c.dest_element_identifier]);
        } else refs.push([r.source_element_identifier, it.title, it.text.trim()]);
      }
      return { rows, refs, summary: `${groups.length} groups, ${practices.length} practices, ${tasks.length} tasks, ${refs.length} references (${refs.filter((r) => r[1].startsWith("SP 800-53")).length} to SP 800-53)` };
    },
  },
};

const P = PUBS[pub];
if (!P || !file || !out) { console.error(`Usage: node scripts/convert-nist-cprt.mjs <${Object.keys(PUBS).join("|")}> <export.json> <output folder>`); process.exit(1); }
const e = JSON.parse(fs.readFileSync(file, "utf8")).response.elements;
if (e.documents?.[0]?.doc_identifier !== P.cprt) { console.error(`This export is ${e.documents?.[0]?.doc_identifier ?? "not a CPRT export"}, not ${P.cprt}.`); process.exit(1); }
const { rows, refs, summary } = P.build(e.elements, e.relationships);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/${P.csv}`, csv("ID,Parent,Title,Text,Type", rows));
// References in the requirements' order, then by source and identifier.
const pos = new Map(rows.map((r, i) => [r[0], i])), cmp = (a, b) => a.localeCompare(b, "en", { numeric: true });
if (P.refs) fs.writeFileSync(`${out}/${P.refs}`, csv(P.refHead, refs.sort((a, b) => pos.get(a[0]) - pos.get(b[0]) || cmp(a[1], b[1]) || cmp(a[2], b[2]))));
console.log(`${e.documents[0].name} ${e.documents[0].version}: ${summary}`);
