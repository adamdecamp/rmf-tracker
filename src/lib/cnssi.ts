import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import { cnssiSelect, cnssiUniform, type CnssiData, type Level } from "./cnssi-core";

const FILE = path.join(APP_ROOT, "data", "cnssi", "cnssi-1253-2022-baselines.json");
let cache: CnssiData | undefined;
export const cnssiData = (): CnssiData => (cache ??= JSON.parse(fs.readFileSync(FILE, "utf8")) as CnssiData);

export const cnssiBaselineAt = (level: Level) => cnssiUniform(cnssiData(), level);
export const cnssiBaselineFor = (cia: { c: Level; i: Level; a: Level }) => cnssiSelect(cnssiData(), cia);
export const cnssiRow = (controlId: string) => cnssiData().controls[controlId];
