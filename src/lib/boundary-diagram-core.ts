// Authorization boundary and data flow diagram (PL-2, CA-3, CM-8; SP 800-18 asks the plan for one), drawn from the
// system's records: components inside the boundary, the ports and services that cross it, interconnections to other
// systems and the external providers it relies on. It stays in step with the records; it is not a substitute for the
// engineering drawing. Pure: a scene of shapes, rendered as SVG text here and as React elements by the page.

export type DComponent = { name: string; kind: string; ip_or_fqdn: string; os: string; version: string; vendor: string; location: string; public_facing: number };
export type DInterconnection = { name: string; partner_system: string; partner_org: string; direction: string; method: string; ports: string; data_types: string; classification: string; cds: number; status: string; pii_shared: number };
export type DPort = { port_low: number; port_high: number; protocol: string; service: string; direction: string; boundary: string; remote: string; status: string };
export type DProvider = { name: string; authorization: string };
export type Input = {
  system: string; acronym: string | null; classification: string; networks: string[]; banner: string; date: string;
  components: DComponent[]; interconnections: DInterconnection[]; ports: DPort[]; providers: DProvider[];
};

export type Shape =
  | { k: "rect"; x: number; y: number; w: number; h: number; cls: "boundary" | "box" | "ext" | "cloud" | "note" | "group" }
  | { k: "text"; x: number; y: number; t: string; cls: "title" | "h" | "b" | "s" | "m" | "banner"; anchor?: "start" | "middle" | "end" }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; cls: "flow" | "inherit"; start?: boolean; end?: boolean };
export type Scene = { w: number; h: number; shapes: Shape[]; title: string; description: string[] };

const W = 1200, LEFT = 20, LW = 220, BX = 290, BW = 540, RX = 960, RW = 220;
/** Most items drawn in a group before "and N more". */
export const CAP = { hardware: 24, software: 14, services: 10, flows: 10, ports: 10, providers: 6 };

/** Cut text to fit a width at roughly 6.2 pixels a character (11 px type). */
export function fit(t: string, px: number, per = 6.2): string {
  const n = Math.max(4, Math.floor(px / per));
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

const portText = (p: DPort) => `${p.protocol} ${p.port_low === p.port_high ? p.port_low : `${p.port_low}-${p.port_high}`}${p.service ? ` ${p.service}` : ""}`;
/** Every flow line runs from the box outside to the boundary, so an arrow at its end points into the system. */
export const arrows = (direction: string) => {
  const d = direction.toLowerCase();
  if (d.startsWith("bi")) return { start: true, end: true };
  return d.startsWith("in") ? { start: false, end: true } : { start: true, end: false };
};

/** Lay out the diagram. */
export function scene(x: Input): Scene {
  const s: Shape[] = [], desc: string[] = [];
  const title = `${x.system}${x.acronym ? ` (${x.acronym})` : ""}: authorization boundary and data flows`;
  let y = 20;
  if (x.banner) { s.push({ k: "text", x: W / 2, y: y + 4, t: fit(x.banner, W - 40), cls: "banner", anchor: "middle" }); y += 22; }
  s.push({ k: "text", x: LEFT, y: y + 14, t: fit(title, W - 40, 8.5), cls: "title" });
  s.push({ k: "text", x: LEFT, y: y + 32, t: `Drawn from RAMP's records on ${x.date}. Not a substitute for the engineering diagram.`, cls: "s" });
  y += 56;
  const top = y;

  // Inside the boundary: hardware as cards, software and services as lists
  const hw = x.components.filter((c) => c.kind === "Hardware"), sw = x.components.filter((c) => c.kind === "Software"), sv = x.components.filter((c) => c.kind === "Service");
  const inner: Shape[] = [];
  let iy = top + 52;
  const cols = 3, cw = (BW - 40 - (cols - 1) * 10) / cols, ch = 44;
  if (hw.length) {
    inner.push({ k: "text", x: BX + 20, y: iy, t: `Hardware (${hw.length})`, cls: "h" }); iy += 10;
    const shown = hw.slice(0, CAP.hardware);
    shown.forEach((c, i) => {
      const cx = BX + 20 + (i % cols) * (cw + 10), cy = iy + Math.floor(i / cols) * (ch + 8);
      inner.push({ k: "rect", x: cx, y: cy, w: cw, h: ch, cls: c.public_facing ? "ext" : "box" });
      inner.push({ k: "text", x: cx + 8, y: cy + 17, t: fit(`${c.name}${c.public_facing ? " (public)" : ""}`, cw - 16, 6.8), cls: "b" });
      inner.push({ k: "text", x: cx + 8, y: cy + 33, t: fit([c.ip_or_fqdn, c.os].filter(Boolean).join(" · ") || c.location || "—", cw - 16), cls: "s" });
    });
    iy += Math.ceil(shown.length / cols) * (ch + 8);
    if (hw.length > shown.length) { inner.push({ k: "text", x: BX + 20, y: iy + 10, t: `and ${hw.length - shown.length} more hardware components`, cls: "s" }); iy += 18; }
    iy += 16;
    desc.push(`Inside the boundary: ${hw.length} hardware component(s)${hw.some((c) => c.public_facing) ? `, ${hw.filter((c) => c.public_facing).length} public-facing` : ""}.`);
  }
  const listGroup = (label: string, items: DComponent[], cap: number, line: (c: DComponent) => string) => {
    if (!items.length) return;
    const shown = items.slice(0, cap), lines = shown.length + (items.length > cap ? 1 : 0);
    const gh = 30 + lines * 16;
    inner.push({ k: "rect", x: BX + 20, y: iy, w: BW - 40, h: gh, cls: "group" });
    inner.push({ k: "text", x: BX + 30, y: iy + 18, t: `${label} (${items.length})`, cls: "h" });
    shown.forEach((c, i) => inner.push({ k: "text", x: BX + 30, y: iy + 36 + i * 16, t: fit(line(c), BW - 60), cls: "m" }));
    if (items.length > cap) inner.push({ k: "text", x: BX + 30, y: iy + 36 + shown.length * 16, t: `and ${items.length - cap} more`, cls: "s" });
    iy += gh + 12;
    desc.push(`Inside the boundary: ${items.length} ${label.toLowerCase()}.`);
  };
  listGroup("Software", sw, CAP.software, (c) => [c.vendor, c.name, c.version].filter(Boolean).join(" "));
  listGroup("Services", sv, CAP.services, (c) => [c.name, c.ip_or_fqdn].filter(Boolean).join(" · "));
  if (!x.components.length) { inner.push({ k: "text", x: BX + BW / 2, y: iy + 20, t: "No components in the inventory yet.", cls: "s", anchor: "middle" }); iy += 40; }

  // Left: ports and services crossing the boundary, grouped by the other end
  const live = x.ports.filter((p) => p.status !== "Removed");
  const byEnd = new Map<string, DPort[]>();
  for (const p of live) { const k = (p.remote || p.boundary || "Unspecified").trim(); byEnd.set(k, [...(byEnd.get(k) ?? []), p]); }
  const ends = [...byEnd.entries()].sort((a, b) => b[1].length - a[1].length);
  const left: Shape[] = [];
  let ly = top + 20;
  const flowsL: { y: number; dir: string }[] = [];
  if (ends.length) left.push({ k: "text", x: LEFT, y: ly - 6, t: "Ports and services (PPSM)", cls: "h" });
  for (const [end, ps] of ends.slice(0, CAP.ports)) {
    const lines = Math.min(ps.length, 4) + (ps.length > 4 ? 1 : 0), bh = 24 + lines * 14;
    left.push({ k: "rect", x: LEFT, y: ly, w: LW, h: bh, cls: "ext" });
    left.push({ k: "text", x: LEFT + 8, y: ly + 16, t: fit(end, LW - 16, 6.8), cls: "b" });
    ps.slice(0, 4).forEach((p, i) => left.push({ k: "text", x: LEFT + 8, y: ly + 31 + i * 14, t: fit(`${portText(p)} · ${p.direction}`, LW - 16), cls: "m" }));
    if (ps.length > 4) left.push({ k: "text", x: LEFT + 8, y: ly + 31 + 4 * 14, t: `and ${ps.length - 4} more`, cls: "s" });
    const dirs = new Set(ps.map((p) => p.direction.toLowerCase().slice(0, 2)));
    flowsL.push({ y: ly + bh / 2, dir: dirs.size > 1 || dirs.has("bi") ? "Bidirectional" : (ps[0]?.direction ?? "") });
    ly += bh + 12;
  }
  if (ends.length > CAP.ports) { left.push({ k: "text", x: LEFT, y: ly + 6, t: `and ${ends.length - CAP.ports} more`, cls: "s" }); ly += 20; }
  if (live.length) desc.push(`Ports and services crossing the boundary: ${live.length} registered, to or from ${ends.length} other end(s): ${ends.slice(0, 6).map(([e]) => e).join(", ")}${ends.length > 6 ? " and more" : ""}.`);
  if (x.networks.length) {
    left.push({ k: "text", x: LEFT, y: ly + 14, t: "Registered networks", cls: "h" }); ly += 16;
    x.networks.slice(0, 6).forEach((n) => { left.push({ k: "text", x: LEFT, y: ly + 14, t: fit(n, LW), cls: "s" }); ly += 14; });
    if (x.networks.length > 6) { left.push({ k: "text", x: LEFT, y: ly + 14, t: `and ${x.networks.length - 6} more`, cls: "s" }); ly += 14; }
    ly += 10;
    desc.push(`Registered networks: ${x.networks.join(", ")}.`);
  }

  // Right: interconnections to other systems
  const ics = x.interconnections.filter((c) => c.status !== "Disconnected");
  const right: Shape[] = [];
  let ry = top + 20;
  const flowsR: { y: number; c: DInterconnection }[] = [];
  if (ics.length) right.push({ k: "text", x: RX, y: ry - 6, t: "Interconnections", cls: "h" });
  for (const c of ics.slice(0, CAP.flows)) {
    const bh = 58;
    right.push({ k: "rect", x: RX, y: ry, w: RW, h: bh, cls: c.status === "Planned" ? "note" : "box" });
    right.push({ k: "text", x: RX + 8, y: ry + 16, t: fit(c.partner_system || c.name, RW - 16, 6.8), cls: "b" });
    right.push({ k: "text", x: RX + 8, y: ry + 31, t: fit([c.partner_org, c.classification].filter(Boolean).join(" · "), RW - 16), cls: "s" });
    right.push({ k: "text", x: RX + 8, y: ry + 46, t: fit([c.status === "Planned" ? "Planned" : "", c.cds ? "Cross-domain" : "", c.pii_shared ? "PII" : "", c.data_types].filter(Boolean).join(" · ") || c.name, RW - 16), cls: "m" });
    flowsR.push({ y: ry + bh / 2, c });
    ry += bh + 12;
  }
  if (ics.length > CAP.flows) { right.push({ k: "text", x: RX, y: ry + 6, t: `and ${ics.length - CAP.flows} more`, cls: "s" }); ry += 20; }
  for (const c of ics) desc.push(`Interconnection: ${c.name} with ${c.partner_system || "a partner system"}${c.partner_org ? ` (${c.partner_org})` : ""}, ${c.direction.toLowerCase()}${c.method ? ` over ${c.method}` : ""}${c.ports ? `, ports ${c.ports}` : ""}${c.cds ? ", through a cross-domain solution" : ""}${c.status === "Planned" ? " (planned)" : ""}.`);

  // The boundary: tall enough for its contents and for the flows on either side
  const bottom = Math.max(iy + 10, ly, ry, top + 160);
  s.push({ k: "rect", x: BX, y: top, w: BW, h: bottom - top, cls: "boundary" });
  s.push({ k: "text", x: BX + 20, y: top + 22, t: fit(`Authorization boundary${x.classification ? ` · ${x.classification}` : ""}`, BW - 40, 7), cls: "h" });
  s.push(...inner, ...left, ...right);
  for (const f of flowsL) s.push({ k: "line", x1: LEFT + LW, y1: f.y, x2: BX, y2: Math.min(Math.max(f.y, top + 10), bottom - 10), cls: "flow", ...arrows(f.dir) });
  for (const f of flowsR) {
    const yy = Math.min(Math.max(f.y, top + 10), bottom - 10);
    s.push({ k: "line", x1: RX, y1: f.y, x2: BX + BW, y2: yy, cls: "flow", ...arrows(f.c.direction) });
    const label = [f.c.method, f.c.ports].filter(Boolean).join(" · ");
    if (label) s.push({ k: "text", x: (BX + BW + RX) / 2, y: (f.y + yy) / 2 - 5, t: fit(label, RX - BX - BW - 10, 5.6), cls: "s", anchor: "middle" });
  }

  // Below: external providers the system inherits from
  let y2 = bottom + 30;
  if (x.providers.length) {
    s.push({ k: "text", x: BX, y: y2, t: "External service providers (controls inherited)", cls: "h" });
    y2 += 12;
    const pw = (BW - 20) / 2;
    x.providers.slice(0, CAP.providers).forEach((p, i) => {
      const px = BX + (i % 2) * (pw + 20), py = y2 + Math.floor(i / 2) * 52;
      s.push({ k: "rect", x: px, y: py, w: pw, h: 42, cls: "cloud" });
      s.push({ k: "text", x: px + 10, y: py + 17, t: fit(p.name, pw - 20, 6.8), cls: "b" });
      s.push({ k: "text", x: px + 10, y: py + 32, t: fit(p.authorization || "Authorization not recorded", pw - 20), cls: "s" });
      s.push({ k: "line", x1: px + pw / 2, y1: py, x2: px + pw / 2, y2: bottom, cls: "inherit" });
    });
    y2 += Math.ceil(Math.min(x.providers.length, CAP.providers) / 2) * 52;
    if (x.providers.length > CAP.providers) { s.push({ k: "text", x: BX, y: y2 + 6, t: `and ${x.providers.length - CAP.providers} more`, cls: "s" }); y2 += 20; }
    desc.push(`External providers: ${x.providers.map((p) => `${p.name}${p.authorization ? ` (${p.authorization})` : ""}`).join(", ")}.`);
  }
  let h = y2 + 20;
  if (x.banner) { s.push({ k: "text", x: W / 2, y: h + 4, t: fit(x.banner, W - 40), cls: "banner", anchor: "middle" }); h += 22; }
  return { w: W, h, shapes: s, title, description: desc };
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const STYLE = `.boundary{fill:#fff;stroke:#b3261e;stroke-width:2;stroke-dasharray:8 5}.box{fill:#f4f7fb;stroke:#5b6b82}.ext{fill:#fff7e6;stroke:#b26a00}.cloud{fill:#eef6ff;stroke:#2f6db5;stroke-dasharray:4 3}.note{fill:#fff;stroke:#8a94a6;stroke-dasharray:3 3}.group{fill:#fafbfc;stroke:#c9d1dc}
text{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;fill:#1b2430}.title{font-size:17px;font-weight:700}.h{font-size:12.5px;font-weight:700}.b{font-size:11.5px;font-weight:600}.s{font-size:10.5px;fill:#4a5668}.m{font-size:10.5px}.banner{font-size:12px;font-weight:700;fill:#1b5e20}
.flow{stroke:#33475b;stroke-width:1.4}.inherit{stroke:#2f6db5;stroke-width:1.2;stroke-dasharray:4 3}`;

/** The scene as a standalone SVG document. */
export function toSvg(sc: Scene): string {
  const parts = sc.shapes.map((p) => {
    if (p.k === "rect") return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="6" class="${p.cls}"/>`;
    if (p.k === "text") return `<text x="${p.x}" y="${p.y}" class="${p.cls}"${p.anchor && p.anchor !== "start" ? ` text-anchor="${p.anchor}"` : ""}>${esc(p.t)}</text>`;
    return `<line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" class="${p.cls}"${p.start ? ' marker-start="url(#a0)"' : ""}${p.end ? ' marker-end="url(#a1)"' : ""}/>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${sc.w}" height="${sc.h}" viewBox="0 0 ${sc.w} ${sc.h}" role="img" aria-labelledby="t d">`
    + `<title id="t">${esc(sc.title)}</title><desc id="d">${esc(sc.description.join(" "))}</desc>`
    + `<defs><style>${STYLE}</style>${MARKERS}</defs><rect width="100%" height="100%" fill="#fff"/>${parts.join("")}</svg>\n`;
}

export const MARKERS = `<marker id="a1" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#33475b"/></marker>`
  + `<marker id="a0" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M10,0 L0,5 L10,10 z" fill="#33475b"/></marker>`;
