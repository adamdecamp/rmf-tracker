import { prohibitedList } from "@/lib/scrm";
import { saveProhibitedSources } from "@/app/actions";
import { Back } from "@/components/ui";

export function ProhibitedSettings({ back }: { back: string }) {
  const list = prohibitedList();
  return (
    <form action={saveProhibitedSources} className="card" id="prohibited">
      <Back to={back} />
      <h2>Prohibited sources (SR-3, SR-5)</h2>
      <p className="small">Inventory vendors, SBOM package suppliers and the supplier register are checked against this list on every system&apos;s Supply chain tab. Matching is by whole words, ignoring case and punctuation. The defaults cover the companies named in FY2019 NDAA §889 (FAR 52.204-25) and Kaspersky (FY2018 NDAA §1634, FAR 52.204-23). Their subsidiaries and affiliates are covered too, so add those names, along with any FCC Covered List or agency entries that apply to you.</p>
      <label className="f">One per line: Name | match text | basis<textarea name="prohibited" rows={8} className="mono small" defaultValue={list.map((p) => `${p.name} | ${p.pattern} | ${p.basis}`).join("\n")} /></label>
      <button className="sm">Save list</button>
    </form>
  );
}
