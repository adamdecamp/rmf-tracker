// FedRAMP Certification Package Overview (FRC-CSO-PKG, CDS-CSO-PUB), the document the Security Decision Record, notifications
// and reports point to by URI, as JSON shaped by FedRAMP's draft schema
// fedramp-certification-package-overview-schema-2026-06-24.json ($schemaVersion 0.5.0). Pure. Identification, certification
// profile, service types, the next Ongoing Certification Report date and third-party resources come from what RAMP holds; the
// rest is entered.

export const DEPLOYMENT_MODELS = ["Public Cloud", "Government-Only Cloud", "Hybrid Cloud", "Community Cloud", "Government Community Cloud"] as const;
export const BUSINESS_CATEGORIES = ["Accounting", "Analytics", "Artificial Intelligence (AI)", "Collaboration", "Communication", "Construction", "Contact Center", "Content Management System (CMS)",
  "Customer Relations Management (CRM)", "Customer Service", "Cybersecurity & Risk Management", "Data Management", "Design & Multimedia", "Development Tools", "Education & Training", "Finance",
  "Fleet Management", "Governance, Risk, and Compliance (GRC)", "Grant Management", "Health & Wellness", "Human Resources", "Law Enforcement", "Learning Management", "Legal & Policy",
  "Marketing & Sales", "Media", "Mobile Device Management (MDM)", "Network Management", "Operations Management", "Research", "Storage", "System Administration", "Talent Development",
  "Talent Management", "Travel Management", "Virtual Private Network (VPN)"] as const;

export type Repo = { types: string[]; url: string; description: string; auth: boolean; access: string };
export type Contact = { type: string; name: string; email: string; phone: string };
export type CpoEntries = {
  providerName: string; uei: string; website: string; logo: string; deploymentModel: string; categories: string[];
  trustCenter: Repo | null; secureConfig: Repo | null; repositories: Repo[]; contacts: Contact[];
  assessorName: string; assessorId: string; advisors: string[]; services: { name: string; description: string; available: string | null }[];
  thirdPartyUse: Record<string, string>;
};
export const EMPTY_CPO: CpoEntries = { providerName: "", uei: "", website: "", logo: "", deploymentModel: "", categories: [], trustCenter: null, secureConfig: null, repositories: [], contacts: [],
  assessorName: "", assessorId: "", advisors: [], services: [], thirdPartyUse: {} };

const URL = /^https?:\/\/[^\s]+$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The schema's US phone pattern, as published.
const PHONE = /^(\+?1[-. ]?)?(\([0-9]{3}\)|[0-9]{3})[-. ]?[0-9]{3}[-. ]?[0-9]{4}( ?([xX]|[eE][xX][tT]\.?|[eE][xX][tT][eE][nN][sS][iI][oO][nN]) ?[0-9]{1,6})?$/;
const LOGO = /\.(png|jpe?g|gif|svg|webp|ico|bmp|tiff?)([?#].*)?$/;

/** Problems with what is entered: format checks the schema applies, so a saved overview isn't rejected later for them. */
export function cpoProblem(e: CpoEntries): string | null {
  if (e.website && !URL.test(e.website)) return "The website must be a full URL.";
  if (e.logo && (!URL.test(e.logo) || !LOGO.test(e.logo))) return "The logo must be a URL to a PNG, JPEG, GIF, SVG, WebP, ICO, BMP or TIFF file.";
  if (e.deploymentModel && !(DEPLOYMENT_MODELS as readonly string[]).includes(e.deploymentModel)) return "Unknown deployment model.";
  const bad = e.categories.find((c) => !(BUSINESS_CATEGORIES as readonly string[]).includes(c));
  if (bad) return `Unknown business category: ${bad}.`;
  for (const r of [e.trustCenter, e.secureConfig, ...e.repositories]) {
    if (!r) continue;
    if (!URL.test(r.url)) return "Each repository needs a full URL.";
    if (!r.description.trim()) return "Describe each repository's contents.";
    if (r.auth && !r.access.trim()) return "A repository that needs authentication needs access request instructions.";
  }
  for (const c of e.contacts) {
    if (!c.type.trim()) return "Give each contact a type, such as Security or Sales.";
    if (c.email && !EMAIL.test(c.email)) return `${c.email} isn't an email address.`;
    if (c.phone && !PHONE.test(c.phone)) return `${c.phone} isn't a US phone number in a form FedRAMP's schema accepts.`;
  }
  if (e.assessorId && !/^\d{6}$/.test(e.assessorId)) return "An assessor's FedRAMP ID is six digits.";
  if (e.assessorId && !e.assessorName.trim()) return "Name the assessor.";
  return null;
}

export type CpoSystem = {
  fedrampId: string; name: string; acronym: string | null; description: string; type: string; path: string; cls: string; cloudModel: string;
  nextOcr: string | null; providers: { name: string; fedrampId: string; authorization: string }[];
};

/** What a complete overview still lacks (CDS-CSO-PUB and the schema's required fields). */
export function cpoGaps(s: CpoSystem, e: CpoEntries) {
  const g: string[] = [];
  if (!s.fedrampId) g.push("the offering's FedRAMP ID (registration profile)");
  if (!e.providerName.trim()) g.push("the provider's name");
  if (!s.description.trim()) g.push("a service description (system description)");
  if (!s.type) g.push("the certification type (registration profile)");
  if (!serviceTypes(s.cloudModel).length) g.push("the cloud service model (registration profile)");
  if (!e.website) g.push("the website");
  if (!e.logo) g.push("the logo URL");
  if (!e.deploymentModel) g.push("the deployment model");
  if (!e.contacts.some((c) => c.type.trim() === "Security")) g.push("a Security contact");
  if (!e.contacts.some((c) => c.type.trim() === "Sales")) g.push("a Sales contact");
  return g;
}

/** RAMP's cloud service model as the schema's service types; Hybrid isn't one of them, so it maps to none. */
export const serviceTypes = (m: string) => (m === "SaaS" || m === "PaaS" || m === "IaaS" ? [m] : []);

const repo = (r: Repo) => ({ repositoryType: r.types.length ? r.types : ["Other"], url: r.url, repositoryDescription: r.description.trim(), authenticationRequired: r.auth, ...(r.access.trim() ? { accessRequestInstructions: r.access.trim() } : {}) });

export function buildCpo(s: CpoSystem, e: CpoEntries) {
  const t = (v: string) => v.trim();
  const certified = s.providers.filter((p) => p.fedrampId);
  const other = s.providers.filter((p) => !p.fedrampId);
  const use = (p: { name: string; authorization: string }) => t(e.thirdPartyUse[p.name] ?? "") || p.authorization || "Hosting or services the offering inherits controls from";
  return {
    serviceIdentification: {
      fedRampPackageId: s.fedrampId || [t(e.providerName), s.acronym ?? ""].filter(Boolean).join(" "), // FedRAMP's instruction when there is no ID
      ...(t(e.uei) ? { ueiNumber: t(e.uei) } : {}),
      providerName: t(e.providerName), serviceName: s.name, serviceAcronym: s.acronym || s.name, serviceDescription: s.description.trim(),
      certificationType: s.type, ...(s.path ? { certificationPath: s.path } : {}), ...(s.cls ? { certificationClass: s.cls } : {}),
      website: t(e.website), logo: t(e.logo),
    },
    serviceProperties: {
      serviceType: serviceTypes(s.cloudModel), deploymentModel: e.deploymentModel,
      ...(e.categories.length ? { businessCategory: e.categories } : {}),
      ...(e.trustCenter ? { trustCenter: repo(e.trustCenter) } : {}),
      ...(e.secureConfig ? { secureConfigurationGuidance: repo(e.secureConfig) } : {}),
      ...(e.repositories.length ? { additionalRepositories: e.repositories.map(repo) } : {}),
      ...(s.nextOcr ? { nextOngoingCertificationReportDate: s.nextOcr } : {}),
    },
    contactInformation: e.contacts.map((c) => ({ contactType: t(c.type), ...(t(c.name) ? { contactName: t(c.name) } : {}), ...(t(c.email) ? { contactEmail: t(c.email) } : {}), ...(t(c.phone) ? { contactPhone: t(c.phone) } : {}) })),
    ...(e.assessorId ? { assessor: { name: t(e.assessorName), assessorID: e.assessorId } } : {}),
    ...(e.advisors.length ? { advisors: e.advisors.map((name) => ({ name })) } : {}),
    ...(e.services.length ? { certifiedServices: e.services.map((x) => ({ serviceName: t(x.name), serviceDescription: t(x.description), ...(x.available ? { dateAvailable: x.available } : {}) })) } : {}),
    ...(s.providers.length ? { thirdPartyInformationResources: {
      ...(certified.length ? { certified: certified.map((p) => ({ fedRampCertifiedThirdPartyInformationResource: p.fedrampId, useCase: use(p) })) } : {}),
      ...(other.length ? { nonCertified: other.map((p) => ({ name: p.name, provider: p.name, useCase: use(p) })) } : {}),
    } } : {}),
  };
}
