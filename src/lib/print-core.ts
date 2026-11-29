// Printed pages carry the classification banner at the top and bottom of every page. Pure.

/** The banner as a CSS string literal: quotes and backslashes escaped, line breaks and angle brackets removed. */
export const cssString = (s: string) => `"${s.replace(/[<>]/g, " ").replace(/[\r\n]+/g, " ").replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/**
 * Print CSS putting the banner in the top and bottom page margins of every printed page (CSS page margin boxes), so
 * printed plans, reports and exports keep their marking without overlapping the content.
 */
export function printMarkCss(banner: string): string {
  const v = cssString(banner.trim());
  const box = `content: ${v}; font: 700 10pt system-ui, sans-serif; color: #000;`;
  return `@media print { @page { @top-center { ${box} } @bottom-center { ${box} } } }`;
}
