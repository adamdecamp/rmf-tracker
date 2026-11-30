import { libEvidenceAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** Accept or reject control evidence. The server refuses acceptance by the person who added it. */
export function EvidenceReview({ id, back, label }: { id: number; back: string; label: string }) {
  return (
    <form action={libEvidenceAction} className="row" style={{ gap: 6, margin: "4px 0 0" }}>
      <Back to={back} /><Hidden name="op" value="review" /><Hidden name="evidence_id" value={id} />
      <input name="note" placeholder="Note (needed to reject)" aria-label={`Review note for ${label}`} style={{ flex: 1, minWidth: 140 }} />
      <button className="sm" name="review" value="Accepted">Accept</button>
      <button className="sm" name="review" value="Rejected">Reject</button>
    </form>
  );
}
