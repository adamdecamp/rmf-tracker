// Comment threads on POA&M items: who may comment, mention, reply, resolve and delete, and how mentions are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const nameOf = (id: number) => get<{ username: string }>("SELECT username FROM users WHERE id = ?", id)!.username;

test("threads, mentions, replies, resolving and deleting", async () => {
  const { addComment, threadsFor, deleteComment, resolveThread, mentionsFor, readMention, readAllMentions, openThreadCount, mentionable } = await import("../../src/lib/comments.ts");
  const admin = user({ admin: true }), isso = user(), viewer = user(), outsider = user(), gone = user();
  const sid = system("TEST comments"), other = system("TEST comments other");
  role(isso, sid, "ISSO"); role(viewer, sid, "VIEW"); role(gone, sid, "ISSO"); role(outsider, other, "ISSO");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const pid = Number(run("INSERT INTO poam_items(system_id, weakness, severity) VALUES (?, 'TEST item', 'Low')", sid).lastInsertRowid);
  const otherPid = Number(run("INSERT INTO poam_items(system_id, weakness, severity) VALUES (?, 'TEST other item', 'Low')", other).lastInsertRowid);
  const at = { entity: "poam" as const, ref: String(pid), parent_id: null };

  assert.throws(() => addComment(outsider, sid, { ...at, body: "TEST hi" }), /don't have access/);
  assert.throws(() => addComment(isso, sid, { ...at, ref: String(otherPid), body: "TEST hi" }), /not part of this system/);
  assert.throws(() => addComment(isso, sid, { ...at, body: `TEST @${nameOf(outsider.id)}` }), /can't see this system/);
  assert.throws(() => addComment(isso, sid, { ...at, body: `TEST @${nameOf(gone.id)}` }), /No active user/);
  assert.deepEqual(mentionable(sid).map((m) => m.username).sort(), [nameOf(isso.id), nameOf(viewer.id)].sort(), "disabled accounts aren't offered");

  const root = addComment(isso, sid, { ...at, body: `TEST please look @${nameOf(viewer.id)} @${nameOf(isso.id)}` });
  assert.equal(openThreadCount(sid), 1);
  assert.deepEqual(mentionsFor(viewer).map((m) => m.comment_id), [root]);
  assert.equal(mentionsFor(isso).length, 0, "mentioning yourself notifies no one");

  // A reply settles the replier's own mentions and reopens a resolved thread.
  resolveThread(isso, sid, root, true);
  assert.equal(openThreadCount(sid), 0);
  assert.throws(() => resolveThread(isso, sid, root, true), /already resolved/);
  const reply = addComment(viewer, sid, { ...at, parent_id: root, body: "TEST done" });
  assert.equal(threadsFor(sid, "poam", String(pid))[0].replies[0].id, reply);
  assert.equal(threadsFor(sid, "poam", String(pid))[0].root.resolved_at, null, "a reply reopens the thread");
  assert.throws(() => addComment(viewer, sid, { ...at, parent_id: reply, body: "TEST nested" }), /Reply to a thread/);
  assert.throws(() => resolveThread(isso, sid, reply, true), /not a reply/);

  // A viewer who didn't start the thread can't resolve it; the author or a working role can.
  const second = addComment(isso, sid, { ...at, body: `TEST second @${nameOf(viewer.id)}` });
  assert.throws(() => resolveThread(viewer, sid, second, true), /Only the person who started/);
  assert.equal(readMention(viewer, second).system_id, sid);
  assert.equal(mentionsFor(viewer).length, 0);
  assert.throws(() => readMention(isso, second), /Mention not found/);

  const third = addComment(isso, sid, { ...at, body: `TEST third @${nameOf(viewer.id)}` });
  assert.throws(() => deleteComment(viewer, sid, third), /only your own/);
  assert.throws(() => deleteComment(admin, other, third), /not found/, "a comment is reached only through its own system");
  deleteComment(admin, sid, third);
  assert.throws(() => deleteComment(isso, sid, third), /already deleted/);
  assert.equal(mentionsFor(viewer).length, 0, "a deleted comment's mentions are cleared");
  assert.throws(() => addComment(isso, sid, { ...at, parent_id: third, body: "TEST reply" }), /deleted/);
  assert.ok(get("SELECT 1 FROM comments WHERE id = ? AND body LIKE 'TEST third%'", third), "the text stays for the record");

  addComment(isso, sid, { ...at, body: `TEST fourth @${nameOf(viewer.id)}` });
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", sid);
  assert.equal(mentionsFor(viewer).length, 0, "mentions on a decommissioned system are not listed");
  assert.equal(readAllMentions(viewer), 1);
});
