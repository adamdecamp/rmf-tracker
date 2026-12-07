import { requireModule } from "@/lib/modules";

/** Pages of the STIG checklists module exist only while it is turned on (Settings, Modules). */
export default function ModuleGuard({ children }: { children: React.ReactNode }) {
  requireModule("stigs");
  return children;
}
