import { libControlAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** Accept or reject a proposed mapping. The server refuses acceptance by the person who proposed it. */
export function MappingReview({ id, back, label }: { id: number; back: string; label: string }) {
  return (
    <form action={libControlAction} className="row" style={{ gap: 6, margin: "4px 0 0" }}>
      <Back to={back} /><Hidden name="op" value="review" /><Hidden name="mapping_id" value={id} />
      <input name="note" placeholder="Note (needed to reject)" aria-label={`Review note for ${label}`} style={{ flex: 1, minWidth: 140 }} />
      <button className="sm" name="review" value="Accepted">Accept</button>
      <button className="sm" name="review" value="Rejected">Reject</button>
    </form>
  );
}
