// One step of the two-installation check, run against one installation's data directory (RMF_DATA_DIR) by
// scripts/two-installs/run.mjs. Uses the server modules directly for setup, then the real API between the two
// running servers for every pull. Tokens go to files in E2E_DIR and are never printed. All data is synthetic.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const E = process.env.E2E_DIR!, HQ = `https://localhost:${process.env.HQ_PORT}`, SUB = `https://localhost:${process.env.SUB_PORT}`;
const lib = (m: string) => import(pathToFileURL(path.resolve("src/lib", m)).href);
const { all, get, run, setSetting, getSetting } = await lib("db.ts");
const step = process.argv[2];
const say = (s: string) => console.log(`  ${step}: ${s}`);

const mkUser = (username: string, admin: boolean) => {
  run("INSERT OR IGNORE INTO users(username, display_name, password_hash, is_admin) VALUES (?,?,?,?)", username, `Check ${username}`, "not-a-real-hash", admin ? 1 : 0);
  return get("SELECT * FROM users WHERE username = ?", username);
};
const admin = () => get("SELECT * FROM users WHERE username = 'check-admin'");
const install = (org: string) => {
  setSetting("org_name", org); setSetting("network_mode", "connected"); setSetting("allowed_hosts", "localhost"); setSetting("api_enabled", "1");
  return mkUser("check-admin", true);
};
const token = (f: string) => fs.readFileSync(path.join(E, f), "utf8");
const dirs = () => new Map(all("SELECT number, title, status, received_from AS \"from\", closed_above_at AS closed_above FROM directives").map((d: { number: string }) => [d.number, d]));

switch (step) {
  case "setup-hq": {
    const { createToken } = await lib("api.ts");
    const { setPostureTargets } = await lib("posture-report.ts");
    const { savePostureSource } = await lib("posture-pull.ts");
    const { saveDirective } = await lib("directives.ts");
    const a = install("CHECK Headquarters");
    const puller = mkUser("check-below-puller", false);
    setSetting("posture_viewers", JSON.stringify([puller.id]));
    fs.writeFileSync(path.join(E, "hq-token"), createToken(puller, "Check: organization below pulls", "read", 1));
    setPostureTargets(a, { authorized: 90 }, new Set(["authorized"]));
    for (const [n, t] of [["CHECK 1", "First order"], ["CHECK 2", "Second order"]]) saveDirective(a, null, { number: n, kind: "TASKORD", title: t, issuer: "CHECK JFHQ", issued_on: "2026-12-01", ack_due: null, comply_due: "2027-01-31", report_due: null, actions: "Patch it", reference: "", controls: "SI-2", pkg_query: "", pkg_versions: "" });
    run("UPDATE directives SET passed_on_at = datetime('now')");
    savePostureSource(a, { name: "CHECK Organization Below", url: SUB, token_env: "RMF_INTEG_CHECK_SUB", unit: "", fisma: false, systems: true, directives: true });
    say("headquarters set up");
    break;
  }
  case "setup-sub": {
    const { createToken } = await lib("api.ts");
    const { saveUpstreamSource } = await lib("posture-pull.ts");
    const a = install("CHECK Organization Below");
    run("INSERT INTO systems(name) VALUES ('CHECK System A')");
    fs.writeFileSync(path.join(E, "sub-token"), createToken(a, "Check: headquarters pulls", "read", 1));
    saveUpstreamSource(a, { url: HQ, token_env: "RMF_INTEG_CHECK_HQ" });
    say("organization below set up");
    break;
  }
  case "sub-pull-1": case "sub-pull-2": case "sub-pull-3": {
    process.env.RMF_INTEG_CHECK_HQ = token("hq-token");
    const { pullUpstreamTargets } = await lib("posture-pull.ts");
    const msg = await pullUpstreamTargets(admin());
    say(msg);
    const d = dirs();
    if (step === "sub-pull-1") {
      assert.match(msg, /received 1 target\(s\) of .* from CHECK Headquarters; directives: 2 new, 0 updated$/);
      assert.equal(JSON.parse(getSetting("upstream_targets")).issued_by, "Check check-admin", "targets name who set them at headquarters");
      assert.equal(d.get("CHECK 1").from, "CHECK Headquarters");
    } else if (step === "sub-pull-2") {
      assert.match(msg, /targets of .* unchanged; directives: 0 new, 0 updated$/, "a repeat pull is unchanged");
    } else {
      assert.match(msg, /unchanged; directives: 0 new, 1 updated, 1 closed by them$/);
      assert.equal(d.get("CHECK 1").title, "First order (amended)");
      assert.deepEqual([d.get("CHECK 2").status, typeof d.get("CHECK 2").closed_above], ["Open", "string"], "closed above, still open here");
    }
    break;
  }
  case "hq-pull-1": case "hq-pull-2": {
    process.env.RMF_INTEG_CHECK_SUB = token("sub-token");
    const { pullPostureSource, postureSources } = await lib("posture-pull.ts");
    const { latestPostureReports, pullsFromHere, reportedDirectives, ourOpenDirectives } = await lib("posture-report.ts");
    const msg = await pullPostureSource(admin(), postureSources()[0].id);
    say(msg);
    assert.match(msg, /received the report of .* from CHECK Organization Below/);
    const latest = latestPostureReports().map((o: { latest: unknown }) => o.latest);
    assert.equal(latest[0].report.systems_count, 1);
    const rd = new Map(reportedDirectives(latest, ourOpenDirectives()).directives.map((x: { number: string }) => [x.number, x]));
    assert.equal(rd.get("CHECK 1").orgs[0].st.state, "No systems", "recorded below, on no system yet");
    const p = pullsFromHere()[0];
    assert.ok(p && p.targets && p.directives && !p.late, "headquarters sees the pulls");
    break;
  }
  case "sub-signed": {
    // Signatures required below: headquarters' key is refused until trusted, then its signed targets pass.
    process.env.RMF_INTEG_CHECK_HQ = token("hq-token");
    const { pullUpstreamTargets } = await lib("posture-pull.ts");
    const { setRequireSigned, trustUpstreamKey, upstreamTargets, signatureState, trustedKeyMap } = await lib("posture-report.ts");
    assert.equal(signatureState(upstreamTargets(), trustedKeyMap()).state, "Unregistered key", "headquarters signs its targets");
    setRequireSigned(admin(), true);
    run("UPDATE directives SET title = 'Changed below' WHERE number = 'CHECK 1'");
    await assert.rejects(pullUpstreamTargets(admin()), /isn't trusted here.*directives failed: signed by a key that isn't trusted here/);
    assert.equal(dirs().get("CHECK 1").title, "Changed below", "directives refused with the targets");
    say("untrusted key refused for targets and directives");
    trustUpstreamKey(admin());
    const msg = await pullUpstreamTargets(admin());
    say(msg);
    assert.match(msg, /unchanged; directives: 0 new, 1 updated$/, "signed directives taken once the key is trusted");
    assert.equal(dirs().get("CHECK 1").title, "First order (amended)");
    assert.equal(signatureState(upstreamTargets(), trustedKeyMap()).state, "Trusted");
    break;
  }
  case "hq-file": {
    // Air-gapped: the passed-on directives as the file an administrator downloads and carries across.
    const { passedOnFile } = await lib("passed-on.ts");
    fs.writeFileSync(path.join(E, "passed-on.json"), JSON.stringify(passedOnFile(all("SELECT * FROM directives WHERE status <> 'Closed'"), true)));
    say("passed-on file written");
    break;
  }
  case "sub-file": {
    // Below, with signed files required and headquarters' key trusted: the file imports, and nothing new comes of it.
    const { importPassedOnFile } = await lib("passed-on.ts");
    const r = importPassedOnFile(admin(), { name: "passed-on.json", data: fs.readFileSync(path.join(E, "passed-on.json")) });
    say(`from ${r.org}: ${r.added} new, ${r.updated} updated, ${r.closed} closed by them`);
    assert.deepEqual([r.org, r.added, r.updated, r.closed], ["CHECK Headquarters", 0, 0, 0], "already received by the pull");
    const t = JSON.parse(fs.readFileSync(path.join(E, "passed-on.json"), "utf8"));
    t.rows[0][2] = "Tampered";
    assert.throws(() => importPassedOnFile(admin(), { name: "passed-on.json", data: Buffer.from(JSON.stringify(t)) }), /checksum doesn't match/);
    say("a changed file refused");
    break;
  }
  case "hq-signed": {
    // Signatures required at headquarters: the organization's key is refused until trusted, then its signed report passes.
    process.env.RMF_INTEG_CHECK_SUB = token("sub-token");
    const { pullPostureSource, postureSources } = await lib("posture-pull.ts");
    const { setRequireSigned, trustReportKey, latestPostureReports, signatureState, trustedKeyMap } = await lib("posture-report.ts");
    const latest = latestPostureReports()[0].latest;
    assert.equal(signatureState(latest.report, trustedKeyMap()).state, "Unregistered key", "the organization signs its report");
    setRequireSigned(admin(), true);
    await assert.rejects(pullPostureSource(admin(), postureSources()[0].id), /isn't trusted|not trusted/);
    say("untrusted key refused");
    trustReportKey(admin(), latest.id);
    const msg = await pullPostureSource(admin(), postureSources()[0].id);
    say(msg);
    assert.match(msg, /received the report|unchanged/);
    assert.equal(signatureState(latestPostureReports()[0].latest.report, trustedKeyMap()).state, "Trusted");
    break;
  }
  case "hq-change": {
    const { closeDirective } = await lib("directives.ts");
    closeDirective(admin(), get("SELECT id FROM directives WHERE number = 'CHECK 2'").id, true, "Rescinded by CHECK FRAGORD 9");
    run("UPDATE directives SET title = 'First order (amended)' WHERE number = 'CHECK 1'");
    say("closed CHECK 2, amended CHECK 1");
    break;
  }
  default: throw new Error(`Unknown step ${step}`);
}
