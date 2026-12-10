import { test } from "node:test";
import assert from "node:assert/strict";
import { named, personNamed } from "../src/lib/name-match-core.ts";

const people = [
  { id: 1, username: "jsmith", display_name: "John Smith" },
  { id: 2, username: "jsmith2", display_name: "john smith" },
  { id: 3, username: "lee", display_name: "Pat Lee" },
];

test("a person by username first, then by a display name only one person has", () => {
  assert.equal(personNamed(people, " JSMITH ").hit?.id, 1);
  assert.equal(personNamed(people, "Pat Lee").hit?.id, 3);
  assert.deepEqual(personNamed(people, "John Smith"), { hit: undefined, count: 2 }, "two people share the name");
  assert.deepEqual(personNamed(people, "nobody"), { hit: undefined, count: 0 });
});

test("records by name: one match, several, or none", () => {
  const comps = [{ id: 1, name: "web01" }, { id: 2, name: "Laptop" }, { id: 3, name: "laptop" }];
  assert.equal(named(comps, (c) => c.name, "WEB01").hit?.id, 1);
  assert.deepEqual(named(comps, (c) => c.name, "laptop"), { hit: undefined, count: 2 });
  assert.deepEqual(named(comps, (c) => c.name, ""), { hit: undefined, count: 0 });
});
