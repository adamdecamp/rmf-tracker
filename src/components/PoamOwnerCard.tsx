import { savePoamOwner } from "@/app/actions";
import { poamOwner, poamSources } from "@/lib/poam-owner";
import { hasRole, type User } from "@/lib/auth";
import { Back, Hidden, Select } from "@/components/ui";

/** Who owns this system's POA&M: RAMP, or a GRC tool it imports from (docs/GRC-SYNC-DESIGN.md). ISSO or admin decides. */
export function PoamOwnerCard({ sysId, u, back }: { sysId: number; u: User; back: string }) {
  const owner = poamOwner(sysId);
  const sources = poamSources(sysId);
  const canSet = hasRole(u, sysId, ["ISSO"]);
  if (!owner && !sources.length) return null;
  return (
    <div className="card">
      <h2>POA&amp;M owner</h2>
      <p className="small mut">
        {owner
          ? <>This system&apos;s POA&amp;M is owned by <b>{owner}</b>. Items imported from it are read-only here: change them in {owner} and import the update, which RAMP applies as the record (its closures and risk acceptances included). Items created in RAMP stay editable.</>
          : <>RAMP owns this system&apos;s POA&amp;M. Items imported from {sources.map((x) => x.ext_source).join(", ")} can be edited here, and later imports from there go through this system&apos;s rules (closure validation; risk acceptance decided here).</>}
      </p>
      {canSet && (
        <form action={savePoamOwner} className="row">
          <Back to={back} /><Hidden name="system_id" value={sysId} />
          <label className="auto small">Owner <Select name="owner" value={owner ?? ""} options={[{ v: "", l: "RAMP" }, ...sources.map((x) => ({ v: x.ext_source, l: `${x.ext_source} (${x.n} imported item${x.n === 1 ? "" : "s"})` }))]} /></label>
          <button className="auto">Save</button>
        </form>
      )}
    </div>
  );
}
