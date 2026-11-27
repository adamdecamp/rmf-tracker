// Converts DISA's U_CCI_List.xml into the compact JSON bundled at data/cci/cci-map.json.
// Usage: node --experimental-strip-types scripts/build-cci.mjs <path-to-U_CCI_List.xml>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { parseCciList } = await import(pathToFileURL(path.join(root, "src", "lib", "stig-core.ts")).href);
const map = parseCciList(fs.readFileSync(process.argv[2], "utf8"));
fs.mkdirSync(path.join(root, "data", "cci"), { recursive: true });
fs.writeFileSync(path.join(root, "data", "cci", "cci-map.json"), JSON.stringify(map));
const n = Object.keys(map.items).length, r4 = Object.values(map.items).filter((x) => x.r4.length).length, r5 = Object.values(map.items).filter((x) => x.r5.length).length;
console.log(`CCI list ${map.version}: ${n} CCIs, ${r4} mapped to Rev 4, ${r5} mapped to Rev 5`);
