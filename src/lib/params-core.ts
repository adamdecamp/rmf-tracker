// Organization values for SP 800-53 organization-defined parameters: values set once by policy (or assigned by DoD, CNSSI
// 1253 or a customer) that each system's controls can start from. Pure: spreadsheet rows and filling one control.

/**
 * Organization values from a spreadsheet whose first row is its header: a parameter column (the catalog's parameter id,
 * such as ac-02_odp.01 in Rev 5 or ac-2_prm_1 in Rev 4) and a value column, with an optional source column. Parameters not in
 * the catalog are reported; blank values are skipped.
 */
export function paramsFromRows(rows: string[][], known: Set<string>): { values: { id: string; value: string; source: string }[]; errors: string[] } {
  const [head, ...body] = rows;
  if (!head) return { values: [], errors: ["The file is empty."] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const id = col(/^param(eter)?( id| identifier)?$/, /^odp/, /^identifier$/), val = col(/value/, /assignment/), src = col(/^source/, /basis/, /authority/);
  if (id < 0 || val < 0) return { values: [], errors: ['Need a "Parameter" column (the catalog parameter id, such as ac-02_odp.01) and a "Value" column in the first row.'] };
  const values: { id: string; value: string; source: string }[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const raw = (r[id] ?? "").trim(), value = (r[val] ?? "").trim().slice(0, 1000);
    if (!raw && !value) return;
    const pid = raw.toLowerCase();
    if (!known.has(pid)) { errors.push(`Row ${i + 2}: "${raw}" is not a parameter in this catalog.`); return; }
    if (!value) return;
    values.push({ id: pid, value, source: src < 0 ? "" : (r[src] ?? "").trim().slice(0, 300) });
  });
  return { values, errors };
}

/** One control's parameter values with its blanks filled from the organization's values; values already set stay. */
export function fillControlParams(paramIds: string[], current: Record<string, string>, org: Map<string, { value: string }>): { next: Record<string, string>; filled: number } {
  const next = { ...current };
  let filled = 0;
  for (const p of paramIds) {
    const v = org.get(p)?.value.trim();
    if (!(current[p] ?? "").trim() && v) { next[p] = v; filled++; }
  }
  return { next, filled };
}
