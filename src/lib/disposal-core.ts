// System disposal (RMF task M-7): what the records say still needs doing before a system is decommissioned. Advisory: the
// decommission step itself is not blocked, because some items (a notice to DISA or the CSSP) happen outside the tool. Pure.

export type DisposalFacts = {
  activeConnections: string[];   // interconnections not yet disconnected
  sanitizationRecords: number;   // media sanitization log entries
  openPoam: number;
  openDirectives: number;
  disnApproval: string;          // ATC, IATC or "" (registration profile)
  cssp: string;                  // CSSP the system is aligned to, or ""
  inheritors: string[];          // systems still inheriting controls from this one (common control provider)
  connectors?: string[];         // integration connectors still enabled for this system
};
export type DisposalItem = { id: string; title: string; done: boolean; detail: string; path: string };

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(", ")} and ${xs.length - 3} more` : xs.join(", "));

export function disposalChecklist(f: DisposalFacts): DisposalItem[] {
  const out: DisposalItem[] = [];
  const add = (id: string, title: string, done: boolean, detail: string, path: string) => out.push({ id, title, done, detail, path });
  add("connections", "Interconnections disconnected and agreements ended (CA-3)", !f.activeConnections.length,
    f.activeConnections.length ? `Still connected: ${list(f.activeConnections)}.` : "No interconnection is still connected.", "interconnections");
  add("inheritors", "No system still inherits controls from this one", !f.inheritors.length,
    f.inheritors.length ? `Still inheriting: ${list(f.inheritors)}. Move them to another provider first.` : "No system inherits controls from this one.", "select");
  add("media", "Media sanitized or destroyed, and recorded (MP-6)", f.sanitizationRecords > 0,
    f.sanitizationRecords ? `${n(f.sanitizationRecords, "record")} in the media sanitization log.` : "Nothing is recorded in the media sanitization log.", "inventory/sanitization");
  add("poam", "Open POA&M items closed or explained", !f.openPoam,
    f.openPoam ? `${n(f.openPoam, "item")} still open.` : "No POA&M item is open.", "poam");
  add("directives", "Open security directives answered", !f.openDirectives,
    f.openDirectives ? `${n(f.openDirectives, "directive")} still open for this system.` : "No directive is open for this system.", "/directives");
  if (f.connectors?.length) add("connectors", "Integration connectors turned off", false,
    `Still enabled: ${list(f.connectors)}. Turn them off and revoke the accounts or API keys they use in those tools; nothing more is imported once the system is decommissioned.`, "/integrations/connectors");
  if (f.disnApproval) add("disn", "DISA told the DISN connection is ending", false, `The registration records an ${f.disnApproval}; ask DISA to terminate the connection approval and update the SNAP or SGS record.`, "prepare#registration");
  if (f.cssp) add("cssp", "CSSP told the system is being retired", false, `Aligned to ${f.cssp}; end the alignment so monitoring stops cleanly.`, "prepare#registration");
  return out;
}
