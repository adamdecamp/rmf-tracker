import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGroupMap, claimGroups, groupsOverage, desiredAccess, roleChanges, roleKey } from "../src/lib/group-map-core.ts";

const systems = [{ id: 1, name: "Demo Mission Application", acronym: "DMA" }, { id: 2, name: "Enterprise Common Services", acronym: "ECS" }];
const ROLES = ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO", "VIEW"];

test("parse rules and report bad lines", () => {
  const { rules, errors } = parseGroupMap(`# RMF access
RMF-Admins = admin
RMF-Users = signin
RMF-DMA-ISSO = isso @ DMA
CN=ECS AO,OU=Groups,DC=example,DC=mil = AO @ Enterprise Common Services
4f1c9a2e-0000-0000-0000-000000000001 = VIEW @ #1
bad line
RMF-X = BOSS @ DMA
RMF-Y = ISSO @ NOPE`, systems, ROLES);
  assert.deepEqual(rules.map((r) => [r.group, r.kind, r.role ?? null, r.systemId ?? null]), [
    ["RMF-Admins", "admin", null, null], ["RMF-Users", "signin", null, null], ["RMF-DMA-ISSO", "role", "ISSO", 1],
    ["CN=ECS AO,OU=Groups,DC=example,DC=mil", "role", "AO", 2], ["4f1c9a2e-0000-0000-0000-000000000001", "role", "VIEW", 1],
  ], "distinguished names with '=' use the last '='; Entra object IDs work");
  assert.equal(errors.length, 3);
  assert.match(errors[0], /^Line 7: expected/);
  assert.match(errors[1], /Line 8: unknown role "BOSS"/);
  assert.match(errors[2], /Line 9: no system "NOPE"/);
});

test("claim values", () => {
  assert.deepEqual(claimGroups(["a", " b ", "", 3]), ["a", "b"]);
  assert.deepEqual(claimGroups("a, b;c"), ["a", "b", "c"]);
  assert.deepEqual(claimGroups(undefined), []);
  assert.ok(groupsOverage({ _claim_names: { groups: "src1" } }, "groups"));
  assert.ok(!groupsOverage({ groups: ["a"] }, "groups"));
});

test("desired access and changes", () => {
  const { rules } = parseGroupMap("RMF-Admins = admin\nRMF-DMA-ISSO = ISSO @ DMA\nRMF-ECS-SCA = SCA @ ECS\nRMF-Users = signin", systems, ROLES);
  const d = desiredAccess(["rmf-dma-isso", "Other"], rules);
  assert.deepEqual([d.matched, d.admin, [...d.roles]], [true, false, ["1|ISSO"]]);
  assert.equal(desiredAccess(["RMF-Users"], rules).matched, true);
  assert.equal(desiredAccess(["Other"], rules).matched, false);
  assert.equal(desiredAccess(["RMF-ADMINS"], rules).admin, true);
  const current = [{ system_id: 1, role: "ISSO", source: "manual" }, { system_id: 2, role: "SCA", source: "sso" }, { system_id: 2, role: "AO", source: "manual" }];
  assert.deepEqual(roleChanges(current, new Set([roleKey(1, "ISSO"), roleKey(1, "SO")])), { grant: ["1|SO"], revoke: ["2|SCA"] }, "manual ISSO kept, manual AO never revoked, SSO SCA revoked");
  assert.deepEqual(roleChanges(current, new Set([roleKey(2, "SCA")])), { grant: [], revoke: [] });
});
