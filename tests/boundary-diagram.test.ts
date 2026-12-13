import { test } from "node:test";
import assert from "node:assert/strict";
import { scene, toSvg, fit, arrows, CAP, type Input } from "../src/lib/boundary-diagram-core.ts";

const input = (): Input => ({
  system: "Demo", acronym: "DMO", classification: "Unclassified", networks: ["NIPRNet"], banner: "UNCLASSIFIED", date: "2026-12-13",
  components: [
    { name: "web01", kind: "Hardware", ip_or_fqdn: "10.0.0.5", os: "RHEL 9", version: "", vendor: "Dell", location: "Rack 4", public_facing: 1 },
    { name: "db01", kind: "Hardware", ip_or_fqdn: "10.0.0.6", os: "RHEL 9", version: "", vendor: "Dell", location: "Rack 4", public_facing: 0 },
    { name: "PostgreSQL", kind: "Software", ip_or_fqdn: "", os: "", version: "16", vendor: "PGDG", location: "", public_facing: 0 },
  ],
  interconnections: [{ name: "Payroll feed", partner_system: "PAY", partner_org: "HR", direction: "Outbound", method: "TLS", ports: "443/tcp", data_types: "Pay records", classification: "Unclassified", cds: 0, status: "Active", pii_shared: 1 },
    { name: "Old link", partner_system: "OLD", partner_org: "", direction: "Inbound", method: "", ports: "", data_types: "", classification: "", cds: 0, status: "Disconnected", pii_shared: 0 }],
  ports: [{ port_low: 443, port_high: 443, protocol: "TCP", service: "HTTPS", direction: "Inbound", boundary: "Internet", remote: "Public users", status: "Registered" },
    { port_low: 22, port_high: 22, protocol: "TCP", service: "SSH", direction: "Inbound", boundary: "Enclave", remote: "Admin VLAN", status: "Removed" }],
  providers: [{ name: "AWS GovCloud", authorization: "FedRAMP High" }],
});

const texts = (x: Input) => scene(x).shapes.filter((s) => s.k === "text").map((s) => (s as { t: string }).t);

test("the scene draws the boundary, components, ports, live connections and providers", () => {
  const sc = scene(input());
  const t = texts(input());
  assert.equal(sc.shapes.filter((s) => s.k === "rect" && s.cls === "boundary").length, 1);
  for (const want of ["web01 (public)", "db01", "PAY", "Public users", "AWS GovCloud", "UNCLASSIFIED"]) assert.ok(t.some((x) => x.includes(want)), want);
  assert.ok(!t.some((x) => x.includes("OLD")), "disconnected interconnections are left out");
  assert.ok(!t.some((x) => x.includes("Admin VLAN")), "removed ports are left out");
  assert.ok(t.some((x) => x.includes("PGDG PostgreSQL 16")));
  assert.ok(sc.description.some((d) => d.includes("Payroll feed with PAY (HR), outbound over TLS, ports 443/tcp")));
});

test("every shape stays inside the drawing", () => {
  const sc = scene(input());
  for (const s of sc.shapes) {
    if (s.k === "rect") assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.w <= sc.w && s.y + s.h <= sc.h, JSON.stringify(s));
    if (s.k === "text") assert.ok(s.x >= 0 && s.x <= sc.w && s.y > 0 && s.y <= sc.h, JSON.stringify(s));
  }
});

test("arrows point the way the data flows", () => {
  assert.deepEqual(arrows("Inbound"), { start: false, end: true });
  assert.deepEqual(arrows("Outbound"), { start: true, end: false });
  assert.deepEqual(arrows("Bidirectional"), { start: true, end: true });
});

test("large systems are capped with a count of the rest", () => {
  const x = input();
  x.components = Array.from({ length: CAP.hardware + 5 }, (_, i) => ({ ...x.components[1], name: `host${i}` }));
  const t = texts(x);
  assert.ok(t.includes("and 5 more hardware components"));
  assert.ok(!t.some((s) => s === `host${CAP.hardware}`));
});

test("an empty system still draws, and says so", () => {
  const sc = scene({ ...input(), components: [], interconnections: [], ports: [], providers: [], networks: [], banner: "" });
  assert.ok(sc.shapes.some((s) => s.k === "text" && s.t === "No components in the inventory yet."));
});

test("the SVG escapes record text and carries a title and description", () => {
  const x = input();
  x.components[0].name = `<script>alert("x")</script> & co`;
  const svg = toSvg(scene(x));
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.match(svg, /^<\?xml/);
  assert.match(svg, /<title id="t">Demo \(DMO\): authorization boundary and data flows<\/title>/);
  assert.match(svg, /<desc id="d">[^<]+<\/desc>/);
});

test("text is cut to fit", () => {
  assert.equal(fit("short", 200), "short");
  assert.ok(fit("x".repeat(100), 62).endsWith("…"));
  assert.equal(fit("x".repeat(100), 62).length, 10);
});
