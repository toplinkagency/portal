"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { pages, verifyManifest, verifyHealthManifest, verifyPageIdentity } = require("../tools/release-contract.cjs");

const source = { appVersion: "5.10.0", eventsVersion: "5.7.14", resetVersion: "5.7.13" };
const sha = "a".repeat(40);
const manifest = {
  ...source, adminVersion: source.appVersion, gitSha: sha,
  buildId: "test-123-1", builtAt: "2026-12-18T00:00:00Z",
  eventsBuildId: "events-" + "a".repeat(24),
  adminBuildId: "admin-" + "b".repeat(24),
  resetBuildId: "reset-" + "c".repeat(24),
};
function html(page, data = manifest) {
  return [
    ['tla-build-id', data.buildId],
    ['tla-app-version', data[page.version]],
    ['tla-module-build-id', data[page.fingerprint]],
  ].map(([name,value]) => '<meta name="' + name + '" content="' + value + '">').join('\n');
}
test("accepts independent module releases bound to the exact deployed commit", () => {
  verifyManifest(manifest, source, sha);
  for (const page of pages) verifyPageIdentity(html(page), manifest, page);
});
test("rejects a stale commit and incorrect independent versions", () => {
  assert.throws(() => verifyManifest({...manifest, gitSha: "b".repeat(40)}, source, sha), /commit/);
  for (const field of ["appVersion", "adminVersion", "eventsVersion", "resetVersion"]) {
    assert.throws(() => verifyManifest({...manifest, [field]: "0.0.0"}, source, sha), /release mismatch/);
  }
});
test("rejects malformed or absent module identity", () => {
  for (const page of pages) assert.throws(() => verifyManifest({...manifest, [page.fingerprint]: "invalid"}, source, sha));
});
test("rejects mixed-deployment HTML, stale fingerprints, duplicate and absent metadata", () => {
  for (const page of pages) {
    for (const field of ["buildId", page.version, page.fingerprint]) {
      assert.throws(() => verifyPageIdentity(html(page, {...manifest,[field]:"stale"}), manifest, page), /stale or incorrect/);
    }
    assert.throws(() => verifyPageIdentity(html(page) + '\n' + html(page), manifest, page), /exactly one/);
    assert.throws(() => verifyPageIdentity("", manifest, page), /exactly one/);
  }
});

test("read-only health check verifies a real deployed identity without weakening the exact-SHA gate", () => {
  verifyHealthManifest({...manifest, gitSha: "b".repeat(40)}, source);
  assert.throws(() => verifyManifest({...manifest, gitSha: "b".repeat(40)}, source, sha), /commit/);
  assert.throws(() => verifyHealthManifest({...manifest, gitSha: "unknown"}, source), /commit/);
  assert.throws(() => verifyHealthManifest({...manifest, eventsVersion: "0.0.0"}, source), /release mismatch/);
});
