import assert from "node:assert/strict";
import { isLocalFirstMode, isCloudflarePreviewMode, isCloudOnlyRoute, assertLegacyCloudAvailable } from "./runtime-profile";
import { isTargetingSabahlotDevProject, isTargetingSabahlotProductionProject, isCloudReadEnabled, isCloudWriteEnabled } from "./land-records/feature-gate";

const key = "NEXT_PUBLIC_SABAHLOT_RUNTIME";
const before = process.env[key];
const beforeUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
try {
  delete process.env[key];
  assert.equal(isLocalFirstMode(), false);
  assert.doesNotThrow(assertLegacyCloudAvailable);
  process.env[key] = "LOCAL-FIRST";
  assert.equal(isLocalFirstMode(), false);
  process.env[key] = "local-first";
  assert.equal(isLocalFirstMode(), true);
  assert.throws(assertLegacyCloudAvailable, /disabled/);
  for (const route of ["/auth", "/auth/callback", "/auth/reset-password", "/admin", "/listing-partners/admin", "/listings/123"]) {
    assert.equal(isCloudOnlyRoute(route), true, route);
  }
  for (const route of ["/", "/manual-beta", "/ar-stakeout", "/local-first", "/author"]) {
    assert.equal(isCloudOnlyRoute(route), false, route);
  }
  for (const ref of ["xsflrehitrmobiyfbfhk", "mrkhhdfxoomkzirwgnwx"]) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${ref}.supabase.co`;
    assert.equal(isTargetingSabahlotDevProject(), false);
    assert.equal(isTargetingSabahlotProductionProject(), false);
    assert.equal(isCloudReadEnabled(), false);
    assert.equal(isCloudWriteEnabled(), false);
  }
  process.env[key] = "cloudflare-preview";
  assert.equal(isCloudflarePreviewMode(), true);
  assert.equal(isLocalFirstMode(), true);
  assert.throws(assertLegacyCloudAvailable, /disabled/);
  assert.equal(isCloudWriteEnabled(), false);
  console.log("Local-First runtime profile: PASS (explicit opt-in, cloud route denial, fail-closed legacy gate)");
} finally {
  if (before === undefined) delete process.env[key]; else process.env[key] = before;
  if (beforeUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = beforeUrl;
}
