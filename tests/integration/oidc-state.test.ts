// The SSO callback only finishes a sign-in in the browser that started it (state cookie), so a callback link with
// someone else's code and state can't sign a victim in as the attacker (login CSRF).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, setSetting } from "../../src/lib/db.ts";
import { finishLogin } from "../../src/lib/oidc.ts";

test("a callback whose state isn't this browser's is refused, and the state is spent", async () => {
  setSetting("oidc_enabled", "1"); setSetting("oidc_issuer", "https://idp.example.test"); setSetting("oidc_client_id", "ramp");
  setSetting("app_base_url", "https://ramp.example.test");
  run("INSERT INTO oidc_states(state, nonce, verifier) VALUES ('attacker-state', 'n', 'v')");
  const q = new URLSearchParams({ state: "attacker-state", code: "attacker-code" });
  await assert.rejects(finishLogin(q, undefined), /not started in this browser/);
  await assert.rejects(finishLogin(q, "attacker-state"), /expired or was already used/, "one use only, even when refused");

  run("INSERT INTO oidc_states(state, nonce, verifier) VALUES ('mine', 'n', 'v')");
  await assert.rejects(finishLogin(new URLSearchParams({ state: "mine", code: "c" }), "someone-elses"), /not started in this browser/);
});
