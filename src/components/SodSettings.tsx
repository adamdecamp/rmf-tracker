import { sodSettings } from "@/lib/sod";
import { saveSodSettings } from "@/app/actions";
import { Back, KeyedSelect } from "@/components/ui";

export function SodSettings({ back }: { back: string }) {
  const c = sodSettings();
  return (
    <div className="card" id="sod">
      <h2>Separation of duties (AC-5)</h2>
      <p className="small">These checks apply to every account, administrators included.</p>
      <form action={saveSodSettings}>
        <Back to={back} />
        <label className="chk"><input type="checkbox" name="sod_reviews" defaultChecked={c.reviews} /> <span><b>Reviews:</b> the person who submits a review (categorization, SSP, SAP, authorization package and the rest) cannot act on it, and one person cannot approve two stages of the same review, even if they hold both roles.</span></label>
        <label className="f">POA&amp;M closures that need validation by a second person (the ISSM or SCA, never the requester)
          <KeyedSelect name="sod_poam_closure" defaultValue={c.closureScope}>
            <option value="high">High and Very High items</option>
            <option value="all">All items</option>
            <option value="off">None</option>
          </KeyedSelect>
        </label>
        <p className="small mut">A closure that needs validation keeps the item open until it is validated, including closures found by rescans. Risk acceptance stays with the AO or AODR.</p>
        <label className="f">Reason (required when turning a check off)<input name="sod_reason" placeholder="For example: one-person team, compensating control documented in the SSP" /></label>
        <button className="sm">Save separation of duties</button>
      </form>
    </div>
  );
}
