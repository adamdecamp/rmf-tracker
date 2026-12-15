import { requireModule } from "@/lib/modules";

/** Pages of the training module exist only while it is turned on (Settings, Modules). */
export default function ModuleGuard({ children }: { children: React.ReactNode }) {
  requireModule("training");
  return children;
}
