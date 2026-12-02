import { moduleGate } from "@/lib/modules";
import { currentUser, audit } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { csv, bannerCsv } from "@/lib/table-core";
import { mappingsCsvRows, MAPPING_CSV_HEAD } from "@/lib/profiles";

/** Every control mapping, in the columns the mappings import reads. */
export async function GET() {
  const off = moduleGate("profiles");
  if (off) return off;
  const u = await currentUser();
  if (!u) return new Response("Sign in required", { status: 401 });
  const rows = mappingsCsvRows();
  audit(u, "Exported control mappings", { details: { rows: rows.length } });
  return new Response(bannerCsv(getSetting("classification_banner") || "", csv([MAPPING_CSV_HEAD, ...rows])), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="control_mappings_${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
