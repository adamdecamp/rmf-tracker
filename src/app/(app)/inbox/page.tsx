import { UnitFilter } from "@/components/UnitFilter";
import { InboxReviews } from "@/components/InboxReviews";
import { InboxMyWork } from "@/components/InboxMyWork";

export const metadata = { title: "Inbox" };

// One place for everything waiting on a person: reviews and decisions for a role they hold first, then the work they own.
// The old My work and Approvals addresses redirect here.
export default async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const unit = Number(sp.unit) || null;
  return (
    <>
      <div className="head"><div><h1>Inbox</h1><div className="sub">Reviews and decisions waiting on a role you hold, then the work you own</div></div></div>
      <section aria-labelledby="h-reviews" className="inbox-part">
        <div className="actions inbox-head"><h2 id="h-reviews">Waiting on your review</h2><UnitFilter unit={unit} /></div>
        <InboxReviews unit={unit} />
      </section>
      <section aria-labelledby="h-mine" className="inbox-part" id="my-work">
        <div className="actions inbox-head"><h2 id="h-mine">My work</h2><span className="small mut">POA&amp;M items, security tool findings and controls you own, and evidence requests assigned to you</span></div>
        <InboxMyWork sp={sp} />
      </section>
    </>
  );
}
