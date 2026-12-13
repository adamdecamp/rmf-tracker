// System registration profile (P-18): the inventory attributes eMASS and agency FISMA inventories record, and
// consistency checks between them. Pure.

export const CLASSIFICATIONS = ["Unclassified", "CUI", "Confidential", "Secret", "Top Secret"] as const;
export const NETWORKS = ["NIPRNet", "SIPRNet", "JWICS", "Internet (public-facing)", "Agency intranet", "Commercial cloud", "Closed restricted network", "Standalone"] as const;
export const CRITICALITY = ["Mission Critical", "Mission Essential", "Mission Support"] as const;
export const CLOUD_MODELS = ["IaaS", "PaaS", "SaaS", "Hybrid"] as const;
export const CLOUD_LEVELS = ["IL2", "IL4", "IL5", "IL6", "FedRAMP Low", "FedRAMP Moderate", "FedRAMP High", "FedRAMP Tailored (LI-SaaS)"] as const;
/** DISA's approval to connect to the DISN: an authorization to connect (ATC) or an interim one (IATC). */
export const CONNECTION_APPROVALS = ["ATC", "IATC", "Pending", "Not required"] as const;
/** Who operates the system: FISMA covers systems used or operated by an agency or by a contractor on its behalf. */
export const OPERATORS = ["Agency", "Contractor"] as const;
/** The DISN networks among those listed, whose connections need that approval. */
export const DISN = ["NIPRNet", "SIPRNet"] as const;

export type Registration = {
  classification: string; networks: string[]; nss: boolean; fisma_reportable: boolean; mission_criticality: string;
  hva: boolean; hva_id: string; cloud_model: string; cloud_level: string; cloud_provider: string;
  cssp_provider: string; cssp_signed: string | null; cssp_expires: string | null;
  connection_approval: string; connection_ref: string; connection_expires: string | null;
  operated_by: string;
  dod_component: string; ditpr_id: string; inventory_id: string;
  /** FedRAMP certification profile under the Consolidated Rules for 2026: type (Rev5 or 20x), path (Program or Agency), class (A to D). */
  fr_type: string; fr_path: string; fr_class: string;
  /** Full URI of the provider's Certification Package Overview (FRC-CSO-PKG), which the Security Decision Record points to. */
  fr_cpo_uri: string;
  /** This offering's FedRAMP ID (as in the Marketplace), named in Significant Change Notifications (SCN-CSO-INF). */
  fr_id: string;
};
export const EMPTY: Registration = {
  classification: "", networks: [], nss: false, fisma_reportable: true, mission_criticality: "", hva: false, hva_id: "",
  cloud_model: "", cloud_level: "", cloud_provider: "", cssp_provider: "", cssp_signed: null, cssp_expires: null, connection_approval: "", connection_ref: "", connection_expires: null, operated_by: "", dod_component: "", ditpr_id: "", inventory_id: "",
  fr_type: "", fr_path: "", fr_class: "", fr_cpo_uri: "", fr_id: "",
};

const RANK: Record<string, number> = { Unclassified: 0, CUI: 1, Confidential: 2, Secret: 3, "Top Secret": 4 };
export const isClassified = (c: string) => (RANK[c] ?? 0) >= 2;
/** Where a classification stands, lowest first; one not recorded counts as the lowest. */
export const classRank = (c: string | null | undefined) => RANK[c ?? ""] ?? 0;

/** DoD-specific checks apply when anything in the profile marks the system as DoD. */
export const isDod = (r: Registration) =>
  r.networks.some((n) => ["NIPRNet", "SIPRNet", "JWICS"].includes(n)) || /^IL/.test(r.cloud_level) || !!r.dod_component.trim() || !!r.ditpr_id.trim() || !!r.cssp_provider.trim();

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** CSSP alignment (DoDI 8530.01): every DoD system is aligned to a cybersecurity service provider under a current agreement. */
export function csspStatus(r: Registration, today: string): { status: "None" | "Current" | "Expiring" | "Expired" | "No dates"; days: number | null } {
  if (!r.cssp_provider.trim()) return { status: "None", days: null };
  if (!r.cssp_expires) return { status: "No dates", days: null };
  const d = days(today, r.cssp_expires);
  return { status: d < 0 ? "Expired" : d <= 90 ? "Expiring" : "Current", days: d };
}

const disnOf = (r: Registration) => r.networks.filter((n) => (DISN as readonly string[]).includes(n));
const approved = (r: Registration) => r.connection_approval === "ATC" || r.connection_approval === "IATC";

/** Where the DISN connection approval stands. "Not needed": no DISN network and no approval recorded. */
export function connectionStatus(r: Registration, today: string): { status: "Not needed" | "None" | "Pending" | "Not required" | "Current" | "Expiring" | "Expired" | "No dates"; days: number | null } {
  const a = r.connection_approval;
  if (!disnOf(r).length && (!a || a === "Not required")) return { status: "Not needed", days: null };
  if (!a) return { status: "None", days: null };
  if (a === "Pending" || a === "Not required") return { status: a, days: null };
  if (!r.connection_expires) return { status: "No dates", days: null };
  const d = days(today, r.connection_expires);
  return { status: d < 0 ? "Expired" : d <= 90 ? "Expiring" : "Current", days: d };
}

export type Check = { level: "red" | "amber"; text: string };

/** Contradictions and gaps in the profile, most serious first. `impact` is the FIPS 199 high-water mark. */
export function checks(r: Registration, sys: { impact: string | null; conf: string | null; avail: string | null; baseline: string | null; registered: boolean; cui?: boolean; ato_expires?: string | null; publicFacing?: number; cuiCrypto?: number; cloudProviders?: number; cmsHvaMissing?: number; cmsHvaApplied?: boolean; classifiedOverlayMissing?: number; marketplace?: { name: string; state: string; text: string }[] }, today: string): Check[] {
  const out: Check[] = [];
  const red = (text: string) => out.push({ level: "red", text }), amber = (text: string) => out.push({ level: "amber", text });
  const c = r.classification, rank = RANK[c] ?? -1, net = new Set(r.networks);

  if (sys.registered) {
    const missing = [!c && "classification", !r.networks.length && "networks", isDod(r) && !r.mission_criticality && "mission criticality"].filter(Boolean);
    if (missing.length) amber(`Registration profile incomplete: ${missing.join(", ")}.`);
  }

  // Classification and networks.
  if (isClassified(c)) {
    const low = ["NIPRNet", "Internet (public-facing)", "Agency intranet", "Commercial cloud"].filter((n) => net.has(n));
    if (low.length) red(`A ${c} system is connected to ${low.join(", ")}, which carr${low.length === 1 ? "ies" : "y"} only unclassified data.`);
    if (!r.nss) red("Systems that process classified information are national security systems (44 U.S.C. 3552(b)(6)); mark it NSS.");
  }
  if (net.has("SIPRNet") && c && rank < 3) red(`SIPRNet carries Secret data, but the system is marked ${c}.`);
  if (net.has("JWICS") && c && rank < 4) red(`JWICS carries Top Secret/SCI data, but the system is marked ${c}.`);
  if (net.has("Standalone") && net.size > 1) amber("Marked standalone but also connected to other networks.");
  if (sys.publicFacing && net.size && !net.has("Internet (public-facing)"))
    amber(`${sys.publicFacing} inventory component${sys.publicFacing === 1 ? " is" : "s are"} marked public-facing, but the Internet is not among the system's networks.`);
  if (sys.publicFacing && net.has("Standalone")) amber("Marked standalone, but inventory components are marked public-facing.");

  // CUI Basic is protected at no less than the Moderate confidentiality impact value (32 CFR 2002.14(c)(2)).
  if ((c === "CUI" || sys.cui) && sys.conf === "Low")
    red(`${c === "CUI" ? "Marked CUI" : "Required to meet SP 800-171 or CMMC Level 2 or 3"}, but confidentiality is categorized Low; CUI is protected at no less than Moderate confidentiality (32 CFR 2002.14(c)(2)).`);

  // Records that mean the system holds CUI, against a profile that says it holds only unclassified, non-CUI data.
  if (c === "Unclassified" && sys.cui) amber("Required to meet SP 800-171 or CMMC Level 2 or 3, which protect CUI, but the highest classification recorded is Unclassified.");
  if (c === "Unclassified" && sys.cuiCrypto)
    amber(`${sys.cuiCrypto} cryptographic use${sys.cuiCrypto === 1 ? " is" : "s are"} marked as protecting CUI, but the highest classification recorded is Unclassified.`);

  // Classified systems select the CNSSI 1253 Classified System Overlay (Rev. 5 systems; counted only when controls are selected).
  // CMS ARS has its own High Value Asset overlay: a designated HVA on a CMS baseline should carry it, and only an HVA should.
  if (r.hva && sys.baseline?.startsWith("cms-") && sys.cmsHvaMissing)
    amber(`Designated a high value asset on a CMS ARS baseline, but ${sys.cmsHvaMissing} control${sys.cmsHvaMissing === 1 ? "" : "s"} of CMS's HVA overlay ${sys.cmsHvaMissing === 1 ? "is" : "are"} not selected (Select step).`);
  if (!r.hva && sys.cmsHvaApplied) amber("CMS's HVA overlay is applied, but the system is not designated a high value asset.");
  if (isClassified(c) && sys.classifiedOverlayMissing)
    amber(`A ${c} system, but ${sys.classifiedOverlayMissing} control${sys.classifiedOverlayMissing === 1 ? "" : "s"} of the CNSSI 1253 Classified System Overlay ${sys.classifiedOverlayMissing === 1 ? "is" : "are"} not selected (Select step).`);

  // National security systems use CNSSI 1253.
  if (r.nss && sys.baseline && !sys.baseline.startsWith("cnssi")) amber("National security systems use the CNSSI 1253 baseline, not the one selected.");
  if (!r.nss && sys.baseline?.startsWith("cnssi")) amber("The CNSSI 1253 baseline is selected, but the system is not marked NSS.");

  // A baseline below the system's impact (FIPS 200 selects the baseline at the high-water mark). CNSSI 1253 keeps
  // C, I and A separate, so it isn't compared here.
  const blLevel = sys.baseline && !sys.baseline.startsWith("cnssi") ? ({ low: 0, "li-saas": 0, moderate: 1, high: 2 } as Record<string, number>)[sys.baseline.split("-").slice(1).join("-")] : undefined;
  const impRank = sys.impact === "High" ? 2 : sys.impact === "Moderate" ? 1 : sys.impact === "Low" ? 0 : undefined;
  if (blLevel !== undefined && impRank !== undefined && blLevel < impRank) red(`The system is ${sys.impact} impact, but a lower baseline is selected; FIPS 200 calls for the ${sys.impact} baseline.`);
  if (sys.baseline?.startsWith("fedramp-") && !r.cloud_model) amber("A FedRAMP baseline is selected, but no cloud service model is recorded; FedRAMP baselines are for cloud services.");
  if (sys.baseline === "fedramp-li-saas" && r.cloud_model && r.cloud_model !== "SaaS") amber(`FedRAMP Tailored LI-SaaS is for software as a service, but the cloud service model is ${r.cloud_model}.`);

  // Cloud: DoD Cloud Computing SRG impact levels and FedRAMP baselines.
  if (r.cloud_model && !r.cloud_level) amber("Cloud-hosted, but no DoD impact level or FedRAMP baseline is recorded.");
  if (r.cloud_model && sys.cloudProviders === 0) amber("Cloud-hosted, but no cloud provider's customer responsibility matrix is recorded, so the controls it provides are not shown as inherited (Implement step).");
  if (r.cloud_level && !r.cloud_model) amber(`A cloud level (${r.cloud_level}) is recorded, but no cloud service model.`);
  // Cloud providers checked against the loaded FedRAMP Marketplace data (SA-9). Not found is pending verification, not a finding.
  for (const m of sys.marketplace ?? []) {
    if (m.state === "Below impact") red(`Cloud provider ${m.name}: ${m.text}`);
    else if (m.state === "Not authorized" || m.state === "Not found") amber(`Cloud provider ${m.name}: ${m.text}`);
  }
  const frSet = [r.fr_type, r.fr_path, r.fr_class].filter(Boolean).length;
  if (frSet && frSet < 3) amber("The FedRAMP 2026 certification profile is incomplete: record its type, path and class to see the rules that apply.");
  if (frSet && !r.cloud_model) amber("A FedRAMP certification profile is recorded, but no cloud service model; FedRAMP certifies cloud service offerings.");
  const lvl = r.cloud_level;
  if (/^IL[245]$/.test(lvl) && isClassified(c)) red(`${lvl} is for unclassified data; classified data needs IL6 (Secret) or a classified environment.`);
  if (lvl === "IL6" && c === "Top Secret") red("IL6 covers data up to Secret; Top Secret needs a TS environment.");
  if (lvl === "IL6" && c && rank < 3) amber(`IL6 is for classified (Secret) data, but the system is marked ${c}.`);
  if (lvl === "IL2" && c === "CUI") red("IL2 is for public or non-CUI data; CUI needs IL4 or IL5.");
  if ((lvl === "IL2" || lvl === "IL4") && sys.conf === "High") amber(`Confidentiality is High; the Cloud Computing SRG generally calls for IL5 or above, not ${lvl}.`);
  const fr: Record<string, number> = { "FedRAMP Tailored (LI-SaaS)": 0, "FedRAMP Low": 0, "FedRAMP Moderate": 1, "FedRAMP High": 2 };
  const need = sys.impact === "High" ? 2 : sys.impact === "Moderate" ? 1 : 0;
  if (lvl in fr && fr[lvl] < need) red(`The system is ${sys.impact} impact, but the cloud service is authorized only at ${lvl}.`);

  // CSSP alignment.
  const cs = csspStatus(r, today);
  if (cs.status === "Expired") red(`The CSSP agreement with ${r.cssp_provider} expired ${-cs.days!} day(s) ago (DoDI 8530.01).`);
  else if (cs.status === "Expiring") amber(`The CSSP agreement with ${r.cssp_provider} expires in ${cs.days} day(s).`);
  else if (cs.status === "No dates") amber(`Aligned to ${r.cssp_provider}, but no agreement expiry date is recorded.`);
  else if (cs.status === "None" && isDod(r)) amber("No CSSP alignment recorded; DoD systems must be aligned to a cybersecurity service provider (DoDI 8530.01).");

  // DISN connection approval (ATC or IATC).
  const cn = connectionStatus(r, today), nets = disnOf(r).join(" and "), a = r.connection_approval;
  if (cn.status === "None") amber(`Connected to ${nets}, but no DISN connection approval (ATC or IATC) is recorded.`);
  else if (cn.status === "Pending") amber(`The DISN connection approval for ${nets} is pending.`);
  else if (cn.status === "Not required" && nets) amber(`The DISN connection approval is marked not required, but the system connects to ${nets}.`);
  else if (cn.status === "Expired") red(`The ${a} expired ${-cn.days!} day(s) ago; the DISN connection is no longer approved.`);
  else if (cn.status === "Expiring") amber(`The ${a} expires in ${cn.days} day(s).`);
  else if (cn.status === "No dates") amber(`An ${a} is recorded, but no expiration date.`);
  if (approved(r) && !nets) amber(`An ${a} is recorded, but neither NIPRNet nor SIPRNet is among the networks.`);
  if (approved(r) && r.connection_expires && sys.ato_expires && r.connection_expires > sys.ato_expires)
    amber(`The ${a} (expires ${r.connection_expires}) outlasts the authorization it rests on, which ends ${sys.ato_expires}.`);

  if (r.hva && !r.hva_id.trim()) amber("Designated a high value asset, but no HVA identifier is recorded (OMB M-19-03).");
  if (r.mission_criticality === "Mission Critical" && sys.avail === "Low") amber("Mission Critical, but availability is categorized Low.");
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));
}

/** Validate form input; returns a problem or null. */
export function inputProblem(r: Registration) {
  if (r.classification && !(CLASSIFICATIONS as readonly string[]).includes(r.classification)) return "Unknown classification.";
  if (r.networks.some((n) => !(NETWORKS as readonly string[]).includes(n))) return "Unknown network.";
  if (r.mission_criticality && !(CRITICALITY as readonly string[]).includes(r.mission_criticality)) return "Unknown mission criticality.";
  if (r.cloud_model && !(CLOUD_MODELS as readonly string[]).includes(r.cloud_model)) return "Unknown cloud service model.";
  if (r.cloud_level && !(CLOUD_LEVELS as readonly string[]).includes(r.cloud_level)) return "Unknown cloud impact level.";
  if (r.cssp_signed && r.cssp_expires && r.cssp_expires < r.cssp_signed) return "The CSSP agreement expires before it was signed.";
  if ((r.cssp_signed || r.cssp_expires) && !r.cssp_provider.trim()) return "Name the CSSP the agreement is with.";
  if (r.connection_approval && !(CONNECTION_APPROVALS as readonly string[]).includes(r.connection_approval)) return "Unknown connection approval.";
  if (r.operated_by && !(OPERATORS as readonly string[]).includes(r.operated_by)) return "Unknown operator.";
  if (r.fr_type && !["Rev5", "20x"].includes(r.fr_type)) return "Unknown FedRAMP certification type.";
  if (r.fr_path && !["Program", "Agency"].includes(r.fr_path)) return "Unknown FedRAMP certification path.";
  if (r.fr_class && !["A", "B", "C", "D"].includes(r.fr_class)) return "Unknown FedRAMP certification class.";
  if (r.fr_id && !/^[A-Za-z0-9_-]{1,40}$/.test(r.fr_id.trim())) return "A FedRAMP ID is letters and digits, such as FR1234567890.";
  if (r.fr_cpo_uri && !/^https:\/\/[^\s]+$/i.test(r.fr_cpo_uri.trim())) return "The Certification Package Overview address must be a full https:// URI.";
  if (r.connection_expires && !approved(r)) return "An expiration date goes with an ATC or IATC; choose which one the system holds.";
  return null;
}
