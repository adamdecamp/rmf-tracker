// A turned-off module's pages are gone, and its forms must do nothing either: each of its server actions starts with
// moduleForm(...). This reads actions.ts and checks the actions of each module's section of the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MODULE_IDS } from "../src/lib/modules-core.ts";

const src = fs.readFileSync(new URL("../src/app/actions.ts", import.meta.url), "utf8");
/** Each exported action with the module it is gated on, or null. */
const gates = new Map([...src.matchAll(/^export async function (\w+)\(fd: FormData\) \{\n(?:  moduleForm\("(\w+)"\);)?/gm)].map((m) => [m[1], m[2] ?? null]));

test("every gate names a real module", () => {
  for (const [name, mod] of gates) if (mod) assert.ok((MODULE_IDS as string[]).includes(mod), `${name}: ${mod}`);
});

test("the actions of each module are gated on it", () => {
  const expected: Record<string, string[]> = {
    threats: ["threatModelAction", "threatEntryAction"],
    stigs: ["importStigs", "deleteChecklist", "stigPoams", "stigToAssessment"],
    scans: ["importScans", "deleteScanImport", "scanPoams"],
    ppsm: ["savePps", "deletePps", "importPpsCsv"],
    inventory: ["saveInventoryItem", "saveSanitization", "saveMaintenance", "iaProductAction"],
    crypto: ["saveCryptoItem", "importCryptoCsv"],
    privacy: ["savePrivacy", "privacyWorkflow"],
    emass: ["saveEmassSettings", "pushEmassPoams"],
    incidents: ["saveIncident", "incidentAction"],
    pentest: ["savePentest", "pentestAction"],
    contingency: ["saveContingencyProfile", "recordContingencyTest"],
    supply: ["uploadSbom", "saveSupplierAction"],
    fedramp: ["ocrAction", "cpoAction", "frVulnAction", "fillFrParamsAction"],
    frameworks: ["fwCreateAction", "fwResultAction", "fwScopeAction", "fwSspAction", "contractAction", "importAssessmentWorkbook"],
    directives: ["directiveAction"],
    personnel: ["savePersonnel", "importPersonnelAction"],
    pki: ["saveCertificate", "importCertificates", "retireCertificate"],
    facilities: ["saveFacility", "retireFacility"],
    profiles: ["profileAction", "libControlAction"],
    integrations: ["integConnectorAction", "integImportAction"],
    audit: ["importAuditStatus"],
    zerotrust: ["ztPoams"],
  };
  for (const [mod, names] of Object.entries(expected)) for (const name of names) assert.equal(gates.get(name), mod, name);
});

test("core work stays available whatever is turned off", () => {
  // Spillage cleanup and account removal must work with every module off; risks are core.
  for (const name of ["integSpillSearchAction", "integSpillRedactAction", "removeAllRolesAction", "reassignOwnedAction", "riskOp", "updateControl", "savePoam"])
    if (gates.has(name)) assert.equal(gates.get(name), null, name);
});
