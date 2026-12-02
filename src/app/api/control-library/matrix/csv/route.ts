import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { libControls, profiles, profileCoverage } from "@/lib/profiles";
import { matrix, matrixCsvRows } from "@/lib/lib-evidence";

/** The cross-framework coverage matrix (mapping coverage, not assessment results). */
export async function GET() {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const cell = matrix(all<{ control_id: number; profile_id: number; relation: string; review: string }>("SELECT control_id, profile_id, relation, review FROM lib_mappings"));
  const rows = matrixCsvRows(libControls().filter((c) => c.status === "Active"), profiles().filter((p) => p.status === "Active"), cell, (id) => profileCoverage(id));
  audit(u, "Exported coverage matrix", { details: { rows: rows.length - 2 } });
  const note = [["Mapping coverage: accepted mappings by relationship. Not an assessment result."], []];
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([...note, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="coverage_matrix_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
