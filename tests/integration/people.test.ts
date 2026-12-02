// A person typed into a PersonPicker (used past PICKER_SELECT_MAX accounts) is read back as that account's id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { personFromForm, typedUsername } from "../../src/lib/people.ts";
import { user } from "./fixtures.ts";

const form = (o: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };

test("typedUsername reads a suggestion or a bare username", () => {
  assert.equal(typedUsername("Pat Lee (plee)"), "plee");
  assert.equal(typedUsername("Pat Lee (account disabled) (plee) "), "plee");
  assert.equal(typedUsername("  plee "), "plee");
});

test("personFromForm finds active accounts by suggestion, username or a unique name, and refuses anything else", () => {
  const a = user({ name: "picker" }), b = user({ name: "picker" }), off = user({ name: "picker" });
  run("UPDATE users SET active = 0 WHERE id = ?", off.id);
  assert.equal(personFromForm(form({ owner_id__who: `${a.display_name} (${a.username})` }), "owner_id"), a.id);
  assert.equal(personFromForm(form({ owner_id__who: b.username.toUpperCase() }), "owner_id"), b.id, "usernames match regardless of case");
  assert.equal(personFromForm(form({ owner_id__who: a.display_name }), "owner_id"), a.id, "a display name that only one account has");
  assert.equal(personFromForm(form({ owner_id__who: "  " }), "owner_id"), 0, "left empty is no one");
  assert.throws(() => personFromForm(form({ owner_id__who: "nobody-here" }), "owner_id"), /No active account/);
  assert.throws(() => personFromForm(form({ owner_id__who: off.username }), "owner_id"), /No active account/, "a disabled account can't be chosen");
  assert.equal(personFromForm(form({ owner_id__who: off.username, owner_id__was: String(off.id) }), "owner_id"), off.id, "but a disabled owner the form already held is kept");
  run("UPDATE users SET display_name = ? WHERE id = ?", a.display_name, b.id);
  assert.throws(() => personFromForm(form({ owner_id__who: a.display_name }), "owner_id"), /No active account/, "a name two accounts share is not a match");
});
