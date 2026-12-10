import "server-only";
import { all, get, run, tx } from "./db";
import { audit, canView, hasRole, type User } from "./auth";
import { getSystem } from "./systems";
import { doneFor, setRequired } from "./frameworks";
import { standing, lifecycle, target, TARGETS } from "./frameworks-core";
import { eligibility, isActive, subStanding, HANDLES, type ContractSystem, type Eligibility, type Sub, type SubStanding } from "./contracts-core";

export type Contract = { id: number; number: string; title: string; customer: string; target: string; handles: string; starts_on: string | null; ends_on: string | null; cage_codes: string; notes: string; created_at: string; updated_at: string };
export type SubView = Sub & { st: SubStanding; updated_at: string | null };
export type ContractView = Contract & { systems: ContractSystem[]; hidden: number; elig: Eligibility; active: boolean; subs: SubView[] };

/** A contract's subcontractors, each with its standing against the flow-down. */
export const subsOf = (c: Pick<Contract, "id" | "target">, day: string): SubView[] =>
  all<Sub & { updated_at: string | null }>("SELECT * FROM contract_subs WHERE contract_id = ? ORDER BY name", c.id).map((s) => ({ ...s, st: subStanding(s, c.target || null, day) }));

const today = () => new Date().toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clip = (s: string, n: number) => s.trim().slice(0, n);
export const getContract = (id: number) => get<Contract>("SELECT * FROM contracts WHERE id = ?", id);

/** How one linked system stands against the contract's required CMMC status. */
function linked(c: Contract, systemId: number, day: string): ContractSystem {
  const sys = getSystem(systemId)!;
  if (!c.target || !target(c.target)?.level) return { system_id: systemId, system: sys.name, standing: null, affirmDue: null, validUntil: null, closeoutDue: null };
  const st = standing(c.target, doneFor(systemId), day);
  const via = st.via, vt = via ? target(via.target) : undefined;
  const life = via && vt?.level ? lifecycle(vt, via.dates, via.affirmed, day) : null;
  return { system_id: systemId, system: sys.name, standing: st, affirmDue: life && (life.state === "Final" || life.state === "Conditional") ? life.affirmDue : null,
    validUntil: life?.validUntil ?? null, closeoutDue: life?.state === "Conditional" ? life.closeoutDue : null };
}

/** Contracts the user can see (administrators: all; others: those linked to a system they can view), with eligibility. */
export function contractsFor(u: User, day = today()): ContractView[] {
  const out: ContractView[] = [];
  for (const c of all<Contract>("SELECT * FROM contracts ORDER BY COALESCE(ends_on, '9999') DESC, number")) {
    const ids = all<{ system_id: number }>("SELECT cs.system_id FROM contract_systems cs JOIN systems s ON s.id = cs.system_id WHERE cs.contract_id = ? ORDER BY s.name", c.id).map((r) => r.system_id);
    const mine = ids.filter((id) => canView(u, id));
    if (!u.is_admin && !mine.length) continue;
    // Eligibility covers every linked system; ones this user can't see are counted, never named. Each system's messages
    // come from that system alone, so the split is exact even when one system's name starts with another's.
    const every = ids.map((id) => linked(c, id, day));
    const elig = eligibility(c, every, day);
    const shown = every.filter((s) => mine.includes(s.system_id)), unseen = every.filter((s) => !mine.includes(s.system_id));
    if (unseen.length) {
      const seen = shown.length ? eligibility(c, shown, day) : { problems: [], warnings: [] };
      const hid = eligibility(c, unseen, day), hp = hid.problems.length, hw = hid.warnings.length;
      elig.problems = [...seen.problems, ...(hp ? [`${hp} problem(s) on linked systems you can't see.`] : [])];
      elig.warnings = [...seen.warnings, ...(hw ? [`${hw} warning(s) on linked systems you can't see.`] : [])];
    }
    out.push({ ...c, systems: shown, hidden: ids.length - mine.length, elig, active: isActive(c, day), subs: subsOf(c, day) });
  }
  return out;
}

export type ContractInput = { number: string; title: string; customer: string; target: string; handles: string; starts_on: string; ends_on: string; cage_codes: string; notes: string };

export function saveContract(u: User, id: number | null, x: ContractInput) {
  const v = {
    number: clip(x.number, 100), title: clip(x.title, 300), customer: clip(x.customer, 200),
    target: TARGETS.some((t) => t.id === x.target && t.level) ? x.target : "", handles: (HANDLES as readonly string[]).includes(x.handles) ? x.handles : "",
    starts_on: DATE.test(x.starts_on) ? x.starts_on : null, ends_on: DATE.test(x.ends_on) ? x.ends_on : null, cage_codes: clip(x.cage_codes, 500), notes: clip(x.notes, 4000),
  };
  if (!v.number) throw new Error("Give the contract number.");
  if (v.starts_on && v.ends_on && v.ends_on < v.starts_on) throw new Error("The contract ends before it starts.");
  if (id) {
    if (!getContract(id)) throw new Error("Contract not found.");
    run("UPDATE contracts SET number = ?, title = ?, customer = ?, target = ?, handles = ?, starts_on = ?, ends_on = ?, cage_codes = ?, notes = ?, updated_at = datetime('now') WHERE id = ?",
      v.number, v.title, v.customer, v.target, v.handles, v.starts_on, v.ends_on, v.cage_codes, v.notes, id);
  } else {
    id = Number(run("INSERT INTO contracts(number, title, customer, target, handles, starts_on, ends_on, cage_codes, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
      v.number, v.title, v.customer, v.target, v.handles, v.starts_on, v.ends_on, v.cage_codes, v.notes, u.id).lastInsertRowid);
  }
  audit(u, "Saved a contract", { entity: "contract", id, details: v });
  // A changed CMMC level reaches systems already linked that don't yet require it.
  if (v.target) for (const r of all<{ system_id: number }>("SELECT system_id FROM contract_systems WHERE contract_id = ?", id)) requireFor(u, r.system_id, v.target, v.number, v.title);
  return id;
}

export function deleteContract(u: User, id: number) {
  const c = getContract(id);
  if (!c) throw new Error("Contract not found.");
  run("DELETE FROM contracts WHERE id = ?", id);
  audit(u, "Deleted a contract", { entity: "contract", id, details: { number: c.number } });
  return c.number;
}

function requireFor(u: User, systemId: number, tgt: string, number: string, title: string) {
  if (get("SELECT 1 FROM system_frameworks WHERE system_id = ? AND target = ?", systemId, tgt)) return false;
  setRequired(u, systemId, tgt, `Contract ${number}${title ? `: ${title}` : ""}`.slice(0, 300));
  return true;
}

/** Link a system that processes the contract's FCI or CUI. Its required CMMC status is recorded on the system if not already. */
export function linkSystem(u: User, contractId: number, systemId: number) {
  const c = getContract(contractId);
  if (!c) throw new Error("Contract not found.");
  if (!getSystem(systemId) || !hasRole(u, systemId, ["ISSM", "SO"])) throw new Error("You need the ISSM or system owner role on that system to link it.");
  return tx(() => {
    if (get("SELECT 1 FROM contract_systems WHERE contract_id = ? AND system_id = ?", contractId, systemId)) throw new Error("That system is already linked.");
    run("INSERT INTO contract_systems(contract_id, system_id) VALUES (?, ?)", contractId, systemId);
    const required = c.target ? requireFor(u, systemId, c.target, c.number, c.title) : false;
    audit(u, "Linked a system to a contract", { system: systemId, entity: "contract", id: contractId, details: { number: c.number, required: required ? c.target : null } });
    return required;
  });
}

export function unlinkSystem(u: User, contractId: number, systemId: number) {
  const c = getContract(contractId);
  if (!c) throw new Error("Contract not found.");
  if (!hasRole(u, systemId, ["ISSM", "SO"])) throw new Error("You need the ISSM or system owner role on that system to unlink it.");
  if (!run("DELETE FROM contract_systems WHERE contract_id = ? AND system_id = ?", contractId, systemId).changes) throw new Error("That system is not linked.");
  audit(u, "Unlinked a system from a contract", { system: systemId, entity: "contract", id: contractId, details: { number: c.number } });
}

export type SubInput = { name: string; cage: string; handles: string; required: string; status: string; conditional: boolean; status_date: string; uid: string; affirmed_on: string; verified_on: string; poc: string; notes: string };

/** Add or update a subcontractor on a contract (administrators). */
export function saveSub(u: User, contractId: number, id: number | null, x: SubInput) {
  const c = getContract(contractId);
  if (!c) throw new Error("Contract not found.");
  const level = (v: string) => (TARGETS.some((t) => t.id === v && t.level) ? v : "");
  const date = (v: string) => (DATE.test(v) ? v : null);
  const v = {
    name: clip(x.name, 300), cage: clip(x.cage, 20).toUpperCase(), handles: (HANDLES as readonly string[]).includes(x.handles) ? x.handles : "", required: level(x.required), status: level(x.status),
    conditional: x.conditional ? 1 : 0, status_date: date(x.status_date), uid: clip(x.uid, 100), affirmed_on: date(x.affirmed_on), verified_on: date(x.verified_on), poc: clip(x.poc, 300), notes: clip(x.notes, 4000),
  };
  if (!v.name) throw new Error("Give the subcontractor's name.");
  const day = today();
  for (const [d, label] of [[v.status_date, "status date"], [v.affirmed_on, "affirmation date"], [v.verified_on, "date checked in SPRS"]] as const) if (d && d > day) throw new Error(`The ${label} is in the future.`);
  if (v.status && !v.status_date) throw new Error("Give the CMMC status date along with the status.");
  if (v.conditional && v.status === "cmmc-l1") throw new Error("Level 1 has no Conditional status (32 CFR 170.21).");
  const cols = ["name", "cage", "handles", "required", "status", "conditional", "status_date", "uid", "affirmed_on", "verified_on", "poc", "notes"] as const;
  if (id) {
    if (!get("SELECT 1 FROM contract_subs WHERE id = ? AND contract_id = ?", id, contractId)) throw new Error("Subcontractor not found.");
    run(`UPDATE contract_subs SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE id = ?`, ...cols.map((k) => v[k]), u.id, id);
  } else {
    id = Number(run(`INSERT INTO contract_subs(contract_id, ${cols.join(", ")}, updated_by, updated_at) VALUES (?, ${cols.map(() => "?").join(",")}, ?, datetime('now'))`, contractId, ...cols.map((k) => v[k]), u.id).lastInsertRowid);
  }
  audit(u, "Saved a subcontractor", { entity: "contract", id: contractId, details: { sub: id, name: v.name, cage: v.cage, status: v.status, status_date: v.status_date } });
  return id;
}

export function deleteSub(u: User, contractId: number, id: number) {
  const s = get<{ name: string }>("SELECT name FROM contract_subs WHERE id = ? AND contract_id = ?", id, contractId);
  if (!s) throw new Error("Subcontractor not found.");
  run("DELETE FROM contract_subs WHERE id = ?", id);
  audit(u, "Removed a subcontractor", { entity: "contract", id: contractId, details: { sub: id, name: s.name } });
  return s.name;
}

/** Every subcontractor on every contract, for the digests. */
export function allSubs(day = today()) {
  return all<Contract>("SELECT * FROM contracts").flatMap((c) => subsOf(c, day).map((sub) => ({ number: c.number, contract_id: c.id, sub, st: sub.st, active: isActive(c, day) })));
}

/** The contracts a system is linked to, for its Frameworks tab. */
export const contractsOf = (systemId: number) => all<Contract>("SELECT c.* FROM contracts c JOIN contract_systems cs ON cs.contract_id = c.id WHERE cs.system_id = ? ORDER BY c.number", systemId);
