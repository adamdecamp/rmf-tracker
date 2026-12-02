// FedRAMP Certification Package Overview: checks matching the schema's formats, what is still missing, and the mapping.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCpo, cpoGaps, cpoProblem, serviceTypes, EMPTY_CPO, type CpoEntries, type CpoSystem } from "../src/lib/fedramp-cpo-core.ts";

const s: CpoSystem = { fedrampId: "FR1234567890", name: "Example Tickets", acronym: "EXT", description: "Ticketing for agencies.", type: "20x", path: "Program", cls: "C", cloudModel: "SaaS", nextOcr: "2027-02-28",
  providers: [{ name: "Example IaaS", fedrampId: "FR0000000001", authorization: "FedRAMP High" }, { name: "Email relay", fedrampId: "", authorization: "" }] };
const e: CpoEntries = { ...EMPTY_CPO, providerName: "Example Co", website: "https://example.com", logo: "https://example.com/logo.png", deploymentModel: "Public Cloud",
  contacts: [{ type: "Security", name: "Security team", email: "security@example.com", phone: "202-555-0123" }, { type: "Sales", name: "", email: "sales@example.com", phone: "" }], thirdPartyUse: { "Email relay": "Outbound notifications" } };

test("checks: URLs, logo file types, phone and email forms, repository access, assessor ID", () => {
  assert.equal(cpoProblem(e), null);
  assert.match(cpoProblem({ ...e, website: "example.com" })!, /full URL/);
  assert.match(cpoProblem({ ...e, logo: "https://example.com/logo.pdf" })!, /PNG, JPEG/);
  assert.match(cpoProblem({ ...e, contacts: [{ type: "Security", name: "", email: "nope", phone: "" }] })!, /isn't an email/);
  assert.match(cpoProblem({ ...e, contacts: [{ type: "Security", name: "", email: "", phone: "555-0123" }] })!, /US phone/);
  assert.equal(cpoProblem({ ...e, contacts: [{ type: "Security", name: "", email: "", phone: "(800) 555-0199 ext. 42" }] }), null);
  assert.match(cpoProblem({ ...e, trustCenter: { types: ["Trust Center"], url: "https://t.example.com", description: "Docs", auth: true, access: "" } })!, /access request/);
  assert.match(cpoProblem({ ...e, assessorId: "12345", assessorName: "X" })!, /six digits/);
  assert.match(cpoProblem({ ...e, categories: ["Gardening"] })!, /Unknown business category/);
});

test("gaps: what the schema and CDS-CSO-PUB need that isn't recorded", () => {
  assert.deepEqual(cpoGaps(s, e), []);
  assert.deepEqual(cpoGaps({ ...s, fedrampId: "", cloudModel: "Hybrid" }, { ...e, contacts: [e.contacts[0]] }), ["the offering's FedRAMP ID (registration profile)", "the cloud service model (registration profile)", "a Sales contact"]);
  assert.deepEqual(serviceTypes("Hybrid"), [], "Hybrid isn't one of the schema's service types");
});

test("mapping: identification from the system, the next OCR date, providers as certified or not, and no ID falls back as FedRAMP says", () => {
  const x = buildCpo(s, e);
  assert.deepEqual(x.serviceIdentification, { fedRampPackageId: "FR1234567890", providerName: "Example Co", serviceName: "Example Tickets", serviceAcronym: "EXT", serviceDescription: "Ticketing for agencies.",
    certificationType: "20x", certificationPath: "Program", certificationClass: "C", website: "https://example.com", logo: "https://example.com/logo.png" });
  assert.deepEqual(x.serviceProperties, { serviceType: ["SaaS"], deploymentModel: "Public Cloud", nextOngoingCertificationReportDate: "2027-02-28" });
  assert.deepEqual(x.thirdPartyInformationResources, { certified: [{ fedRampCertifiedThirdPartyInformationResource: "FR0000000001", useCase: "FedRAMP High" }],
    nonCertified: [{ name: "Email relay", provider: "Email relay", useCase: "Outbound notifications" }] });
  assert.deepEqual(x.contactInformation[1], { contactType: "Sales", contactEmail: "sales@example.com" });
  assert.equal(buildCpo({ ...s, fedrampId: "" }, e).serviceIdentification.fedRampPackageId, "Example Co EXT", "the CSP's name and acronym when there is no FedRAMP ID");
  assert.equal("thirdPartyInformationResources" in buildCpo({ ...s, providers: [] }, e), false);
});
