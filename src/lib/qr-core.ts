// A small QR code encoder (ISO/IEC 18004) for the two-factor setup page, so an authenticator app can scan the
// otpauth:// address. Byte mode, error correction level M, versions 1 to 10 (up to 213 bytes, far more than an
// otpauth address needs). Written here because the app takes no runtime dependencies and runs air-gapped. Pure.

type Ver = { total: number; ec: number; blocks: number[]; align: number[] };
// Level M: total codewords, error correction codewords per block, data codewords per block, alignment centres.
const VERSIONS: Ver[] = [
  { total: 26, ec: 10, blocks: [16], align: [] },
  { total: 44, ec: 16, blocks: [28], align: [6, 18] },
  { total: 70, ec: 26, blocks: [44], align: [6, 22] },
  { total: 100, ec: 18, blocks: [32, 32], align: [6, 26] },
  { total: 134, ec: 24, blocks: [43, 43], align: [6, 30] },
  { total: 172, ec: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
  { total: 196, ec: 18, blocks: [31, 31, 31, 31], align: [6, 22, 38] },
  { total: 242, ec: 22, blocks: [38, 38, 39, 39], align: [6, 24, 42] },
  { total: 292, ec: 22, blocks: [36, 36, 36, 37, 37], align: [6, 26, 46] },
  { total: 346, ec: 26, blocks: [43, 43, 43, 43, 44], align: [6, 28, 50] },
];

// GF(256) arithmetic with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
function gfMul(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 255;
}
function rsDivisor(degree: number) {
  const r = new Array<number>(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) { const next = j + 1 < degree ? (r[j + 1] ?? 0) : 0; r[j] = gfMul(r[j] ?? 0, root) ^ next; }
    root = gfMul(root, 2);
  }
  return r;
}
function rsRemainder(data: number[], div: number[]) {
  const r = new Array<number>(div.length).fill(0);
  for (const b of data) {
    const f = b ^ (r.shift() as number);
    r.push(0);
    div.forEach((c, i) => { r[i] = (r[i] ?? 0) ^ gfMul(c, f); });
  }
  return r;
}

export type QrMatrix = boolean[][];

/** The QR matrix for these bytes (true = dark), or null when the text is too long for version 10. */
export function qrEncode(text: string): QrMatrix | null {
  const bytes = [...Buffer.from(text, "utf8")];
  const vi = VERSIONS.findIndex((v, i) => {
    const capBits = v.blocks.reduce((a, b) => a + b, 0) * 8;
    return 4 + (i + 1 < 10 ? 8 : 16) + bytes.length * 8 <= capBits;
  });
  const v = VERSIONS[vi];
  if (!v) return null;
  const version = vi + 1, size = version * 4 + 17;
  const dataCap = v.blocks.reduce((a, b) => a + b, 0);

  // Data bits: mode, count, bytes, terminator, then pad bytes.
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, dataCap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let p = 0; data.length < dataCap; p ^= 1) data.push(p ? 0x11 : 0xec);

  // Split into blocks, add error correction, interleave.
  const div = rsDivisor(v.ec);
  const blocks: number[][] = [], ecs: number[][] = [];
  let k = 0;
  for (const n of v.blocks) { const blk = data.slice(k, k + n); k += n; blocks.push(blk); ecs.push(rsRemainder(blk, div)); }
  const words: number[] = [];
  for (let i = 0; i < Math.max(...v.blocks); i++) for (const b of blocks) if (i < b.length) words.push(b[i] ?? 0);
  for (let i = 0; i < v.ec; i++) for (const e of ecs) words.push(e[i] ?? 0);

  const mod: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fn: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  // Every coordinate drawn is inside the matrix, so the row lookups below always find a row.
  const get = (g: boolean[][], x: number, y: number) => g[y]?.[x] ?? false;
  const putCell = (g: boolean[][], x: number, y: number, v: boolean) => { const row = g[y]; if (row) row[x] = v; };
  const set = (x: number, y: number, dark: boolean) => { putCell(mod, x, y, dark); putCell(fn, x, y, true); };

  // Timing patterns, finder patterns with separators, alignment patterns.
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = v.align;
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set((al[i] ?? 0) + dx, (al[j] ?? 0) + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // Reserve the format areas (drawn for real after masking) and the version blocks.
  const drawFormat = (mask: number) => {
    const d = (0 << 3) | mask; // level M is 00
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((d << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((b >>> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, dark); set(c, a, dark);
    }
  }

  // Codewords in the zigzag, two columns at a time from the bottom right, skipping the vertical timing column.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!get(fn, x, y) && i < words.length * 8) { putCell(mod, x, y, (((words[i >>> 3] ?? 0) >>> (7 - (i & 7))) & 1) === 1); i++; }
    }
  }

  const MASKS: ((x: number, y: number) => boolean)[] = [
    (x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (m: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!get(fn, x, y) && MASKS[m]?.(x, y)) putCell(mod, x, y, !get(mod, x, y)); };

  let best = 0, bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m); drawFormat(m);
    const s = penalty(mod);
    if (s < bestScore) { bestScore = s; best = m; }
    applyMask(m); // XOR again undoes it
  }
  applyMask(best); drawFormat(best);
  return mod;
}

/** The mask penalty (rules 1 to 4 of the standard): lower is easier for a scanner. */
function penalty(m: QrMatrix) {
  const n = m.length;
  let score = 0, dark = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1, s = 0;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) { run++; if (run === 5) s += 3; else if (run > 5) s++; } else run = 1;
    }
    // Finder-like 1:1:3:1:1 with four light modules on one side.
    for (let i = 0; i + 10 < n; i++) {
      const p = [1, 0, 1, 1, 1, 0, 1].every((b, k) => get(i + k) === !!b);
      if (p && [7, 8, 9, 10].every((k) => !get(i + k))) s += 40;
      const q = [1, 0, 1, 1, 1, 0, 1].every((b, k) => get(i + 4 + k) === !!b);
      if (q && [0, 1, 2, 3].every((k) => !get(i + k))) s += 40;
    }
    return s;
  };
  const at = (x: number, y: number) => m[y]?.[x] ?? false; // always inside the n-by-n matrix
  for (let y = 0; y < n; y++) score += line((i) => at(i, y));
  for (let x = 0; x < n; x++) score += line((i) => at(x, i));
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = at(x, y);
    if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) score += 3;
  }
  for (const row of m) for (const c of row) if (c) dark++;
  score += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  return score;
}

/** The matrix as an SVG path (one unit per module) with the standard four-module quiet zone around it. */
export function qrSvgPath(m: QrMatrix): { d: string; size: number } {
  const parts: string[] = [];
  m.forEach((row, y) => row.forEach((c, x) => { if (c) parts.push(`M${x + 4} ${y + 4}h1v1h-1z`); }));
  return { d: parts.join(""), size: m.length + 8 };
}

/** For tests: the Reed-Solomon pieces. */
export const _rs = { gfMul, rsDivisor, rsRemainder };
