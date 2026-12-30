// Offline regression: replace fetch in a fresh process before loading the script.
// Fixtures are randomly generated; no actual Supabase request or credential is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./public-surface-negative.mjs", import.meta.url));
const prefix = "SABAHLOT_SECURITY_";
const env = {
  [prefix + "TARGET_NAME"]: "dev",
  [prefix + "SUPABASE_URL"]: "https://xsflrehitrmobiyfbfhk.supabase.co",
  [prefix + "PUBLISHABLE_KEY"]: "sb_publishable_offline_test",
  [prefix + "ELIGIBLE_LISTING_ID"]: randomUUID(),
  [prefix + "INACTIVE_LISTING_ID"]: randomUUID(),
  [prefix + "EXPIRED_LISTING_ID"]: randomUUID(),
  [prefix + "NO_CONSENT_LISTING_ID"]: randomUUID(),
  [prefix + "FIXTURE_ATTESTED_AT"]: new Date().toISOString(),
};
function run(overrides = {}, mode = "valid") {
  const mock = `
    import assert from "node:assert/strict";
    globalThis.fetch = async (url, init) => {
      console.log("MOCK_FETCH");
      assert.equal(new URL(url).origin, process.env.SABAHLOT_SECURITY_SUPABASE_URL);
      assert.equal(init.redirect, "error");
      if (!url.includes("/rpc/")) return new Response("[]", {status: 200});
      const id = JSON.parse(init.body).listing_id;
      if (id !== process.env.SABAHLOT_SECURITY_ELIGIBLE_LISTING_ID)
        return new Response("[]", {status: 200});
      const mode = ${JSON.stringify(mode)};
      const row = mode === "empty" ? {} : mode === "leak"
        ? {phone: "test", email: null, display_name: null, company_name: null, private: "hidden"}
        : mode === "no-channel" ? {phone: "", email: null, display_name: "QA", company_name: null}
        : {phone: "test", email: null, display_name: "QA", company_name: null};
      return new Response(JSON.stringify([row]), {status: 200});
    };
  `;
  const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mock), script], {
    env: {...env, ...overrides},
    encoding: "utf8",
    timeout: 10000,
  });
  assert.ifError(result.error);
  return {status: result.status, output: result.stdout + result.stderr};
}

test("valid mocked private-table and RPC checks pass; redirect policy enforced", () => {
  const r = run();
  assert.equal(r.status, 0, r.output);
  assert.equal((r.output.match(/MOCK_FETCH/g) || []).length, 7);
});
for (const [name, overrides, expected] of [
  ["incorrect dev origin", {[prefix + "SUPABASE_URL"]: "https://unrelated.supabase.co"}, "origin does not match"],
  ["unknown target", {[prefix + "TARGET_NAME"]: "preview"}, "Unknown security target"],
  ["duplicate fixture IDs", {[prefix + "INACTIVE_LISTING_ID"]: env[prefix + "ELIGIBLE_LISTING_ID"].toUpperCase()}, "IDs must be distinct"],
  ["stale attestation", {[prefix + "FIXTURE_ATTESTED_AT"]: "2000-01-01T00:00:00Z"}, "older than 24 hours"],
  ["secret key rejected", {[prefix + "PUBLISHABLE_KEY"]: "sb_secret_offline_test"}, "Refusing to run"],
]) {
  test(name + " fails before any request", () => {
    const r = run(overrides);
    assert.notEqual(r.status, 0);
    assert.ok(r.output.includes(expected), r.output);
    assert.ok(!r.output.includes("MOCK_FETCH"), r.output);
  });
}
for (const mode of ["empty", "leak", "no-channel"]) {
  test("invalid eligible contact row: " + mode, () => {
    const r = run({}, mode);
    assert.notEqual(r.status, 0);
    assert.match(r.output, /eligible fixture: (unexpected RPC contact schema|expected a non-empty contact channel)/);
    assert.ok(!r.output.includes("hidden"), r.output);
  });
}
