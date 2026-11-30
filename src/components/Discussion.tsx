import { threadsFor, mentionable, segments, canResolve, canDelete, WORK_ROLES, type Comment, type Entity } from "@/lib/comments";
import { hasRole, type User } from "@/lib/auth";
import { commentAction } from "@/app/actions";
import { Back, Hidden, fmtDate } from "@/components/ui";

/** Comment threads on one record (a control, POA&M item, evidence request or framework assessment), with @mentions. */
export function Discussion({ u, systemId, entity, record: rref, back, label }: { u: User; systemId: number; entity: Entity; record: string; back: string; label: string }) {
  const threads = threadsFor(systemId, entity, rref);
  const people = mentionable(systemId);
  const known = new Set(people.map((p) => p.username.toLowerCase()));
  const works = hasRole(u, systemId, WORK_ROLES);
  const to = `${back}${back.includes("#") ? "" : "#discussion"}`;
  const open = threads.filter((t) => !t.root.resolved_at && !t.root.deleted_at);
  const closed = threads.filter((t) => t.root.resolved_at || t.root.deleted_at);
  const F = ({ op, id, children }: { op: string; id?: number; children: React.ReactNode }) => (
    <form action={commentAction} style={{ display: "inline" }}>
      <Back to={to} /><Hidden name="system_id" value={systemId} /><Hidden name="entity" value={entity} /><Hidden name="ref" value={rref} /><Hidden name="op" value={op} />{id && <Hidden name="comment_id" value={id} />}{children}
    </form>
  );
  const Body = ({ c }: { c: Comment }) => (
    <div style={{ marginBottom: 8 }}>
      <div className="small"><b>{c.author ?? "Former user"}</b> <span className="mut">{fmtDate(c.created_at)}</span>
        {!c.deleted_at && canDelete({ userId: u.id, authorId: c.author_id, isAdmin: !!u.is_admin }) && <> <F op="delete" id={c.id}><button className="link small" aria-label={`Delete comment by ${c.author ?? "former user"} from ${fmtDate(c.created_at)}`}>Delete</button></F></>}
      </div>
      {c.deleted_at ? <p className="small mut" style={{ margin: "2px 0" }}><i>Comment deleted{c.deleter ? ` by ${c.deleter}` : ""}.</i></p>
        : <p className="small" style={{ whiteSpace: "pre-wrap", margin: "2px 0" }}>{segments(c.body, known).map((s, i) => s.m ? <b key={i} className="mention">{s.t}</b> : <span key={i}>{s.t}</span>)}</p>}
    </div>
  );
  const Thread = ({ root, replies }: { root: Comment; replies: Comment[] }) => (
    <div style={{ borderLeft: "3px solid var(--line)", paddingLeft: 10, marginBottom: 14 }}>
      <Body c={root} />
      {replies.length > 0 && <div style={{ paddingLeft: 14 }}>{replies.map((r) => <Body key={r.id} c={r} />)}</div>}
      {!root.deleted_at && (
        <>
          <details>
            <summary className="small">Reply</summary>
            <form action={commentAction} style={{ marginTop: 6 }}>
              <Back to={to} /><Hidden name="system_id" value={systemId} /><Hidden name="entity" value={entity} /><Hidden name="ref" value={rref} /><Hidden name="op" value="reply" /><Hidden name="parent_id" value={root.id} />
              <label className="f"><span className="sr-only">Reply to {root.author ?? "this thread"}</span><textarea name="body" required maxLength={8000} style={{ minHeight: 50 }} placeholder={root.resolved_at ? "Replying reopens the thread" : "Reply"} /></label>
              <button className="sm">Post reply</button>
            </form>
          </details>
          <div className="actions" style={{ marginTop: 6 }}>
          {canResolve({ userId: u.id, authorId: root.author_id, worksRecord: works }) && (root.resolved_at
            ? <F op="reopen" id={root.id}><button className="sm">Reopen</button></F>
            : <F op="resolve" id={root.id}><button className="sm">Resolve</button></F>)}
          {root.resolved_at && <span className="small mut">Resolved{root.resolver ? ` by ${root.resolver}` : ""} {fmtDate(root.resolved_at)}</span>}
          </div>
        </>
      )}
    </div>
  );
  return (
    <div className="card" id="discussion">
      <h2>Discussion{open.length > 0 && <span className="mut"> ({open.length} open)</span>}</h2>
      {open.map((t) => <Thread key={t.root.id} {...t} />)}
      {!threads.length && <p className="small mut">No comments yet.</p>}
      {closed.length > 0 && <details><summary className="small">{closed.length} resolved or deleted thread(s)</summary><div style={{ marginTop: 8 }}>{closed.map((t) => <Thread key={t.root.id} {...t} />)}</div></details>}
      <form action={commentAction} style={{ marginTop: 10 }}>
        <Back to={to} /><Hidden name="system_id" value={systemId} /><Hidden name="entity" value={entity} /><Hidden name="ref" value={rref} /><Hidden name="op" value="add" />
        <label className="f">New comment on {label}<textarea name="body" required maxLength={8000} style={{ minHeight: 60 }} placeholder="Ask a question or leave a note. Type @username to notify someone." /></label>
        {people.length > 0 && <p className="small mut" style={{ marginTop: 0 }}>Can be mentioned: {people.map((p, i) => <span key={p.username}>{i > 0 && ", "}<span className="mono">@{p.username}</span> ({p.roles.split(",").join(", ")})</span>)}</p>}
        <button className="pri sm">Post comment</button>
      </form>
    </div>
  );
}
