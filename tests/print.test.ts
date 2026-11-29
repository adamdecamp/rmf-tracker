import { test } from "node:test";
import assert from "node:assert/strict";
import { cssString, printMarkCss } from "../src/lib/print-core.ts";

const BS = String.fromCharCode(92); // a backslash, spelled out so no tool rewrites it

test("the banner prints at the top and bottom of every page, safely quoted", () => {
  assert.equal(cssString("CUI"), '"CUI"');
  assert.equal(cssString(`SECRET//"NOFORN"${BS}x`), `"SECRET//${BS}"NOFORN${BS}"${BS}${BS}x"`);
  assert.equal(cssString("CUI</style><script>"), '"CUI /style  script "', "nothing can close the style element");
  assert.equal(cssString("line one\r\nline two"), '"line one line two"');
  const css = printMarkCss("  CUI  ");
  assert.match(css, /^@media print \{ @page \{ @top-center \{ content: "CUI"; .*\} @bottom-center \{ content: "CUI"; .*\} \} \}$/);
});
