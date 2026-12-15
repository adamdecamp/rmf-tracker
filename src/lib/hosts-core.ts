// Which outbound hosts the current configuration needs, and whether each is on the allow list. Pure.

export type HostNeed = { host: string; why: string[]; allowed: boolean; refused: boolean };

/** Host names out of URLs; anything that isn't an http or https URL is ignored. */
export function hostsOf(urls: string[]): string[] {
  const out: string[] = [];
  for (const u of urls) { try { const x = new URL(u); if (x.protocol === "http:" || x.protocol === "https:") out.push(x.hostname.toLowerCase()); } catch { /* not a URL */ } }
  return out;
}

/** Hosts named as refused in error text: connector errors and the scheduled downloads' results. */
export function refusedHosts(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) for (const m of (t ?? "").matchAll(/(?:Add ([a-z0-9.-]+) to the outbound allow list|Outbound host ([a-z0-9.-]+) is not on the allow list)/gi)) out.push((m[1] ?? m[2] ?? "").toLowerCase());
  return out;
}

/** Merge what each feature needs into one row per host, with whether it's allowed and whether it was refused recently. */
export function hostNeeds(needs: { host: string; why: string }[], refused: { host: string; why: string }[], allowed: string[]): HostNeed[] {
  const allow = new Set(allowed.map((h) => h.toLowerCase()));
  const by = new Map<string, HostNeed>();
  const add = (host: string, why: string, wasRefused: boolean) => {
    const h = host.toLowerCase();
    const row = by.get(h) ?? { host: h, why: [], allowed: allow.has(h), refused: false };
    if (!row.why.includes(why)) row.why.push(why);
    row.refused ||= wasRefused;
    by.set(h, row);
  };
  for (const n of needs) add(n.host, n.why, false);
  for (const r of refused) add(r.host, r.why, true);
  // Hosts still missing first, then the rest, each by name.
  return [...by.values()].sort((a, b) => Number(a.allowed) - Number(b.allowed) || a.host.localeCompare(b.host));
}
