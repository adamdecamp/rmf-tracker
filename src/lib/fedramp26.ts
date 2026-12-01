import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import type { FrData } from "./fedramp26-core";

export const FR26_SOURCE = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "data", "fedramp", "fedramp-consolidated-rules-source.json"), "utf8")) as {
  release: string; releaseUrl: string; published: string; files: { rules: { path: string } };
};
let cache: FrData | undefined;
/** The bundled FedRAMP Consolidated Rules for 2026, as published. */
export const fr26 = (): FrData => (cache ??= JSON.parse(fs.readFileSync(path.join(APP_ROOT, FR26_SOURCE.files.rules.path), "utf8")) as FrData);
