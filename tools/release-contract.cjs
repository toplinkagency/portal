"use strict";
const assert = require("node:assert/strict");

const pages = Object.freeze([
  { file: "index.html", version: "eventsVersion", fingerprint: "eventsBuildId", prefix: "events" },
  { file: "admin.html", version: "adminVersion", fingerprint: "adminBuildId", prefix: "admin" },
  { file: "reset-password.html", version: "resetVersion", fingerprint: "resetBuildId", prefix: "reset" },
]);

// A successful deployment must match the source contract for every module,
// including modules that deliberately retain an independent version.
function verifyManifest(manifest, source, expectedSha) {
  assert.equal(manifest.appVersion, source.appVersion, "Global release mismatch");
  assert.equal(manifest.adminVersion, source.appVersion, "Admin release mismatch");
  assert.equal(manifest.eventsVersion, source.eventsVersion, "Events release mismatch");
  assert.equal(manifest.resetVersion, source.resetVersion, "Password reset release mismatch");
  assert.match(manifest.buildId, /^[A-Za-z0-9._-]+$/, "Invalid deployment identity");
  assert.ok(Number.isFinite(Date.parse(manifest.builtAt)), "Invalid build timestamp");
  if (expectedSha) assert.equal(manifest.gitSha, expectedSha, "Unexpected deployment commit");
  for (const page of pages) {
    assert.match(manifest[page.fingerprint], new RegExp("^" + page.prefix + "-[a-f0-9]{24}$"), "Invalid module identity: " + page.file);
  }
}

function verifyPageIdentity(html, manifest, page) {
  // The static build emits canonical, double-quoted metadata. Reject
  // duplicates rather than accepting a matching tag alongside stale tags.
  for (const [field, expected] of [
    ["tla-build-id", manifest.buildId],
    ["tla-app-version", manifest[page.version]],
    ["tla-module-build-id", manifest[page.fingerprint]],
  ]) {
    const matches = [...html.matchAll(new RegExp('<meta\\s+name="' + field + '"\\s+content="([^"]*)"\\s*/?>', "gi"))];
    assert.equal(matches.length, 1, page.file + ": expected exactly one " + field);
    assert.equal(matches[0][1], expected, page.file + ": stale or incorrect " + field);
  }
}

// A scheduled health probe verifies the deployed release/version and all
// linked identities; main can contain documentation-only commits after deploy.
// Never use this mode as the exact-SHA publication gate.
function verifyHealthManifest(manifest, source) {
  verifyManifest(manifest, source);
  assert.match(manifest.gitSha, /^[a-f0-9]{40}$/, "Missing or invalid deployed commit");
}

module.exports = { pages, verifyManifest, verifyHealthManifest, verifyPageIdentity };
