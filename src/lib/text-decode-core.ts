/**
 * An uploaded text file's content. Windows PowerShell 5.1 writes UTF-16 (little-endian, with a byte order mark) from
 * Out-File and ">", so exports saved there are decoded by their mark; anything without one is read as UTF-8. The
 * spillage screen and the parsers both use this, so they always see the same text.
 */
export function decodeText(data: Buffer): string {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString("utf16le");
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    const le = Buffer.from(data.subarray(2, 2 + ((data.length - 2) & ~1)));
    le.swap16();
    return le.toString("utf16le");
  }
  return data.toString("utf8").replace(/^﻿/, "");
}
