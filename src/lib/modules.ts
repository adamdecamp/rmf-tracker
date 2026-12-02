import "server-only";
import { notFound } from "next/navigation";
import { getSetting, setSetting } from "./db";
import { audit, type User } from "./auth";
import { MODULES, MODULE_IDS, enabledFrom, moduleOfProgram, moduleOfWorkflow, moduleOfReminder, type ModuleId } from "./modules-core";
export * from "./modules-core";

/** The modules this installation has turned on (all of them until an administrator turns some off). */
export function enabledModules(): Set<ModuleId> {
  let off: unknown = [];
  try { off = JSON.parse(getSetting("modules_off") || "[]"); } catch { off = []; }
  return enabledFrom(off);
}
export const moduleOn = (id: ModuleId) => enabledModules().has(id);

/** For a page or layout of a module: a turned-off module's pages don't exist. */
export function requireModule(id: ModuleId) {
  if (!moduleOn(id)) notFound();
}

/** Whether an accreditation program, workflow kind or reminder kind is available (the core's always are). */
export const programOn = (program: string) => { const m = moduleOfProgram(program); return !m || moduleOn(m); };
export const workflowOn = (kind: string) => { const m = moduleOfWorkflow(kind); return !m || moduleOn(m); };
export const reminderOn = (kind: string, on = enabledModules()) => { const m = moduleOfReminder(kind); return !m || on.has(m); };

/** Turn modules on or off (administrators). Data is kept either way. */
export function setModules(u: User | null, on: string[]) {
  const keep = new Set(on.filter((x) => (MODULE_IDS as string[]).includes(x)));
  const off = MODULE_IDS.filter((id) => !keep.has(id));
  const before = enabledModules();
  setSetting("modules_off", JSON.stringify(off));
  const turnedOn = MODULES.filter((m) => keep.has(m.id) && !before.has(m.id)).map((m) => m.name);
  const turnedOff = MODULES.filter((m) => !keep.has(m.id) && before.has(m.id)).map((m) => m.name);
  if (u && (turnedOn.length || turnedOff.length)) audit(u, "Changed modules", { details: { on: turnedOn, off: turnedOff } });
  return { turnedOn, turnedOff };
}

/** For API routes of a module: a 404 response while it is turned off, otherwise null. */
export function moduleGate(id: ModuleId): Response | null {
  if (moduleOn(id)) return null;
  const name = MODULES.find((m) => m.id === id)?.name ?? id;
  return new Response(JSON.stringify({ error: `The ${name} module is turned off on this installation.` }, null, 2), { status: 404, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
