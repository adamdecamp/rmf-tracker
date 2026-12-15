// The QR code on the two-factor set-up page: right size for the text, the fixed patterns where scanners look for them,
// valid format information, and error correction that checks out. (Decoded with a real QR reader for every version
// while it was written; see the pull request.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { qrEncode, qrSvgPath, _rs } from "../src/lib/qr-core.ts";

const versionOf = (m: boolean[][]) => (m.length - 17) / 4;

test("the smallest version that holds the text, up to version 10", () => {
  assert.equal(versionOf(qrEncode("x".repeat(14))!), 1);
  assert.equal(versionOf(qrEncode("x".repeat(15))!), 2);
  assert.equal(versionOf(qrEncode("x".repeat(106))!), 6);
  assert.equal(versionOf(qrEncode("x".repeat(213))!), 10);
  assert.equal(qrEncode("x".repeat(214)), null);
  const uri = "otpauth://totp/Acme%20Command%3Ajane.doe?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Acme%20Command&algorithm=SHA1&digits=6&period=30";
  assert.ok(versionOf(qrEncode(uri)!) <= 8);
});

test("finder patterns sit in three corners with timing lines between", () => {
  for (const len of [10, 60, 150, 200]) {
    const m = qrEncode("y".repeat(len))!, n = m.length;
    for (const [x0, y0] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
        const d = Math.max(Math.abs(i - 3), Math.abs(j - 3));
        assert.equal(m[y0 + j][x0 + i], d !== 2, `finder at ${x0},${y0}`);
      }
    }
    for (let i = 8; i < n - 8; i++) { assert.equal(m[6][i], i % 2 === 0); assert.equal(m[i][6], i % 2 === 0); }
    assert.equal(m[n - 8][8], true, "the dark module");
  }
});

test("both copies of the format information agree, are level M and pass their BCH check", () => {
  for (const len of [5, 40, 120, 210]) {
    const m = qrEncode("z".repeat(len))!, n = m.length;
    const a: boolean[] = [], b: boolean[] = [];
    for (let i = 0; i <= 5; i++) a.push(m[i][8]);
    a.push(m[7][8], m[8][8], m[8][7]);
    for (let i = 9; i < 15; i++) a.push(m[8][14 - i]);
    for (let i = 0; i < 8; i++) b.push(m[8][n - 1 - i]);
    for (let i = 8; i < 15; i++) b.push(m[n - 15 + i][8]);
    assert.deepEqual(a, b);
    const bits = a.reduce((v, x, i) => v | ((x ? 1 : 0) << i), 0) ^ 0x5412;
    assert.equal(bits >>> 13, 0, "level M is 00");
    let rem = bits >>> 10;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    assert.equal(((bits >>> 10) << 10) | rem, bits, "BCH remainder");
  }
});

test("Reed-Solomon: a block with its error correction evaluates to zero at every generator root", () => {
  const data = [...Buffer.from("otpauth://totp/test")];
  for (const ec of [10, 16, 26]) {
    const word = [...data, ..._rs.rsRemainder(data, _rs.rsDivisor(ec))];
    let root = 1;
    for (let i = 0; i < ec; i++) {
      let acc = 0;
      for (const c of word) acc = _rs.gfMul(acc, root) ^ c;
      assert.equal(acc, 0, `syndrome ${i} with ${ec} codewords`);
      root = _rs.gfMul(root, 2);
    }
  }
});

test("the SVG path has a quiet zone and one square per dark module", () => {
  const m = qrEncode("hello")!;
  const { d, size } = qrSvgPath(m);
  assert.equal(size, m.length + 8);
  assert.equal(d.split("M").length - 1, m.flat().filter(Boolean).length);
  assert.ok(d.startsWith("M4 4h1"), "starts at the quiet zone's edge");
});
