// Implementation statement quality (S-4, I-1; SP 800-18 and SP 800-53A expect a statement to say who does what, how and
// how often): fixed rules, no AI, that flag statements an assessor would send back. Each finding is a prompt for the
// writer, not a verdict on the control. Pure: the server passes the statement, the control's own text and its status.

export type Issue = "placeholder" | "too-short" | "copied-control" | "future-tense" | "unfilled-parameter" | "no-role" | "duplicate" | "na-unexplained";

export const ISSUES: Record<Issue, { label: string; why: string }> = {
  "placeholder": { label: "Placeholder text", why: "The statement is a placeholder (TBD, TODO, “not yet documented”, “see SSP”), not a description." },
  "too-short": { label: "Too short to assess", why: "A statement this short says too little for an assessor to examine, interview or test." },
  "copied-control": { label: "Repeats the control's own text", why: "Most of the statement is the control requirement itself; say how this system meets it." },
  "future-tense": { label: "Future tense on an implemented control", why: "The control is marked implemented, but the statement says what will or is planned to happen." },
  "unfilled-parameter": { label: "Unfilled parameter", why: "The statement still carries an [Assignment: …] or [Selection: …] placeholder; give the organization's value." },
  "no-role": { label: "No responsible role", why: "Nobody is named as responsible for the control (the responsible role is blank and the statement names no role)." },
  "duplicate": { label: "Same text on many controls", why: "The same statement is pasted on several controls; each control needs its own account." },
  "na-unexplained": { label: "Not applicable without a reason", why: "Not applicable needs a justification that says why the control does not apply." },
};

/** Statements shorter than this many characters are too short to assess. */
export const MIN_LENGTH = 60;
/** The same statement on this many controls or more is flagged. */
export const DUPLICATE_AT = 4;

const PLACEHOLDER = /^\s*(implementation not yet documented|not (yet )?documented|tbd|tbc|to be (determined|documented|completed|added)|todo|pending|placeholder|lorem ipsum.*|n\/?a|none|see (the )?ssp|see above|same as above|xxx+|\?+|-+|\.+)\s*\.?\s*$/i;
const PLACEHOLDER_IN = /\b(lorem ipsum|TODO|TBD|XXX)\b|\[(?:insert|add|describe|enter|fill in)[^\]]*\]|<(?:insert|describe)[^>]*>/;
const FILL_IN = /\[(?:insert|add|describe|enter|fill in)[^\]]*\]|<(?:insert|describe)[^>]*>|\blorem ipsum\b/i;
// Planning words only: "the system will lock the account" describes behavior and is not flagged.
const FUTURE = /\b(will be (implemented|configured|deployed|established|developed|installed|documented|put in place|completed|enabled|procured|acquired|developed)|(is|are) (planned|scheduled) (to|for)|plans? to (implement|deploy|configure|establish|develop|install|document)|intends? to|(is|are) going to|in the future|(has|have) not (yet )?been (implemented|configured|deployed)|not yet (implemented|in place|deployed))\b/i;
const UNFILLED = /\[(Assignment|Selection)( \(one or more\))?:|\{\{\s*insert:\s*param/i;
const ROLE_WORDS = /\b(ISSO|ISSM|ISSE|AO|AODR|SCA|CISO|CIO|SAISO|SAOP|system owner|system administrator|sysadmin|administrators?|network (team|engineers?)|help ?desk|security (team|office|officer|staff)|service desk|data owner|program manager|privacy officer|DBA|database administrator|operations (team|staff)|engineers?|custodian|personnel|staff|team|office|department|division|contractor|provider|CSP|SOC|CSSP|NOC|branch)\b/i;
const IMPLEMENTED = new Set(["Implemented", "Alternative Implementation", "Partially Implemented"]);

const norm = (s: string) => s.toLowerCase().replace(/«[^»]*»/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set("the a an and or of to for in on by with is are be as that this its it at from".split(" "));
const words = (s: string) => norm(s).split(" ").filter((w) => w && !STOP.has(w));

/** Share of the statement's word pairs that come straight from the control text (0 to 1). */
export function overlap(statement: string, controlText: string): number {
  const pairs = (ws: string[]) => { const out: string[] = []; for (let i = 0; i + 1 < ws.length; i++) out.push(`${ws[i]} ${ws[i + 1]}`); return out; };
  const s = pairs(words(statement)), c = new Set(pairs(words(controlText.replace(/^\s*[a-z0-9.()]+\s/gim, ""))));
  if (s.length < 4 || !c.size) return 0;
  return s.filter((p) => c.has(p)).length / s.length;
}

export type Input = { statement: string; status: string; controlText: string; responsibleRole: string; justification?: string };

/** What is wrong with one statement, without the across-controls duplicate check. */
export function checkStatement(x: Input): Issue[] {
  const st = x.statement.trim(), out: Issue[] = [];
  if (x.status === "Not Applicable") {
    if ((st + " " + (x.justification ?? "")).trim().length < 20 || PLACEHOLDER.test(st)) out.push("na-unexplained");
    return out;
  }
  if (!st) return out; // a missing statement is the readiness check's "Implementation statements"
  if (PLACEHOLDER.test(st) || PLACEHOLDER_IN.test(st) || FILL_IN.test(st)) out.push("placeholder");
  else if (st.length < MIN_LENGTH) out.push("too-short");
  if (UNFILLED.test(st)) out.push("unfilled-parameter");
  if (!out.includes("placeholder") && overlap(st, x.controlText) >= 0.6) out.push("copied-control");
  if (IMPLEMENTED.has(x.status) && x.status !== "Partially Implemented" && FUTURE.test(st)) out.push("future-tense");
  if (IMPLEMENTED.has(x.status) && !x.responsibleRole.trim() && !ROLE_WORDS.test(st)) out.push("no-role");
  return out;
}

export type Row = { control_id: string; label: string } & Input;
export type Finding = { control_id: string; label: string; issues: Issue[]; statement: string };

/** Every selected control's findings, with statements pasted on DUPLICATE_AT or more controls flagged too. */
export function checkAll(rows: Row[]): Finding[] {
  const seen = new Map<string, number>();
  for (const r of rows) { const k = norm(r.statement); if (k.length >= 20) seen.set(k, (seen.get(k) ?? 0) + 1); }
  const out: Finding[] = [];
  for (const r of rows) {
    const issues = checkStatement(r);
    const k = norm(r.statement);
    if (r.status !== "Not Applicable" && k.length >= 20 && (seen.get(k) ?? 0) >= DUPLICATE_AT && !issues.includes("placeholder")) issues.push("duplicate");
    if (issues.length) out.push({ control_id: r.control_id, label: r.label, issues, statement: r.statement });
  }
  return out;
}

/** Counts by issue, in the order issues are listed. */
export function tally(f: Finding[]): { issue: Issue; label: string; n: number }[] {
  return (Object.keys(ISSUES) as Issue[]).map((issue) => ({ issue, label: ISSUES[issue].label, n: f.filter((x) => x.issues.includes(issue)).length })).filter((t) => t.n);
}
