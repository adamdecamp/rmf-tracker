import path from "node:path";

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/**
 * The request body, read up to `max` bytes. A Content-Length over the cap is refused before reading, and a body sent
 * without one (chunked) is cut off as soon as it passes the cap, so an upload can't fill the server's memory.
 */
export async function readCapped(req: Request, max: number): Promise<Buffer> {
  const tooBig = () => new Error(`The upload is larger than ${mb(max)}.`);
  if (Number(req.headers.get("content-length") ?? 0) > max) throw tooBig();
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => {}); throw tooBig(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks, n);
}

/**
 * Files sent to an import endpoint: the "file" fields of multipart/form-data, or the raw body named by ?filename=
 * (or `fallbackName`). The whole request is capped at `max` bytes. Names are reduced to their base name.
 */
export async function uploadedFiles(req: Request, max: number, fallbackName?: string): Promise<{ name: string; data: Buffer }[]> {
  const type = req.headers.get("content-type") ?? "";
  const body = await readCapped(req, max);
  if (type.startsWith("multipart/form-data")) {
    const form = await new Response(new Uint8Array(body), { headers: { "content-type": type } }).formData();
    const out: { name: string; data: Buffer }[] = [];
    for (const f of form.getAll("file")) if (f instanceof File && f.size) out.push({ name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) });
    return out;
  }
  const name = new URL(req.url).searchParams.get("filename") || fallbackName || "";
  if (!name) throw new Error("Give the file name in ?filename=, or send multipart/form-data.");
  return body.length ? [{ name: path.basename(name), data: body }] : [];
}
